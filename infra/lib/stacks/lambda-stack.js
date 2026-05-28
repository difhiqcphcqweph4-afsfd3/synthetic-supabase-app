"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.LambdaStack = void 0;
const cdk = __importStar(require("aws-cdk-lib"));
const lambda = __importStar(require("aws-cdk-lib/aws-lambda"));
const aws_lambda_nodejs_1 = require("aws-cdk-lib/aws-lambda-nodejs");
const apigateway = __importStar(require("aws-cdk-lib/aws-apigateway"));
const secretsmanager = __importStar(require("aws-cdk-lib/aws-secretsmanager"));
const iam = __importStar(require("aws-cdk-lib/aws-iam"));
const logs = __importStar(require("aws-cdk-lib/aws-logs"));
const fs = __importStar(require("fs"));
const path = __importStar(require("path"));
class LambdaStack extends cdk.Stack {
    api;
    apiGatewayDomain;
    constructor(scope, id, props) {
        super(scope, id, props);
        const { environment } = props;
        // 1. Reference secrets from Secrets Manager
        const appSecrets = secretsmanager.Secret.fromSecretNameV2(this, 'AppSecrets', `synthetic-supabase-app/${environment}/secrets`);
        // 2. Create Lambda execution role with AWSLambdaBasicExecutionRole + Secrets Manager read
        const lambdaRole = new iam.Role(this, 'LambdaExecutionRole', {
            assumedBy: new iam.ServicePrincipal('lambda.amazonaws.com'),
            managedPolicies: [
                iam.ManagedPolicy.fromAwsManagedPolicyName('service-role/AWSLambdaBasicExecutionRole'),
            ],
        });
        // Grant Secrets Manager read access
        appSecrets.grantRead(lambdaRole);
        // 4. Create API Gateway RestApi with stage "api", CloudWatch logging, throttling
        const logGroup = new logs.LogGroup(this, 'ApiGatewayAccessLogs', {
            retention: environment === 'prod'
                ? logs.RetentionDays.TEN_YEARS
                : logs.RetentionDays.ONE_WEEK,
            removalPolicy: cdk.RemovalPolicy.DESTROY,
        });
        this.api = new apigateway.RestApi(this, 'AppApi', {
            restApiName: `synthetic-supabase-app-${environment}`,
            description: `API Gateway for synthetic-supabase-app (${environment})`,
            deployOptions: {
                stageName: 'api',
                accessLogDestination: new apigateway.LogGroupLogDestination(logGroup),
                accessLogFormat: apigateway.AccessLogFormat.jsonWithStandardFields(),
                loggingLevel: apigateway.MethodLoggingLevel.INFO,
                dataTraceEnabled: false,
                throttlingRateLimit: 100,
                throttlingBurstLimit: 200,
            },
            // No CORS config needed — CloudFront proxies /api/* to avoid cross-origin issues
        });
        this.apiGatewayDomain = `${this.api.restApiId}.execute-api.${this.region}.amazonaws.com`;
        // 5. Auto-discover functions from lambda/ directory
        // repoRoot is the parent of the infra/ directory — must be the projectRoot so
        // NodejsFunction can locate lambda/ entry files that live outside infra/
        const repoRoot = path.join(__dirname, '..', '..', '..');
        const lambdaDir = path.join(repoRoot, 'lambda');
        const functionDirs = fs
            .readdirSync(lambdaDir, { withFileTypes: true })
            .filter((entry) => entry.isDirectory())
            .map((entry) => entry.name);
        // Log retention based on environment
        const logRetention = environment === 'prod'
            ? logs.RetentionDays.TEN_YEARS
            : logs.RetentionDays.ONE_WEEK;
        // 6. For each function: NodejsFunction with esbuild bundling, API Gateway resource + methods
        for (const funcName of functionDirs) {
            const functionEntry = path.join(lambdaDir, funcName, 'index.ts');
            // Skip if no index.ts entry point exists
            if (!fs.existsSync(functionEntry)) {
                continue;
            }
            // Sanitise name for CDK logical IDs: replace non-alphanumeric with '-', then PascalCase
            const logicalId = funcName
                .split(/[^a-zA-Z0-9]+/)
                .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
                .join('');
            const fn = new aws_lambda_nodejs_1.NodejsFunction(this, `${logicalId}Function`, {
                functionName: `synthetic-supabase-app-${environment}-${funcName}`,
                runtime: lambda.Runtime.NODEJS_LATEST,
                timeout: cdk.Duration.seconds(30),
                memorySize: 512,
                role: lambdaRole,
                entry: functionEntry,
                handler: 'handler',
                // projectRoot must cover both infra/ and lambda/ — use the repo root
                projectRoot: repoRoot,
                logGroup: new logs.LogGroup(this, `${logicalId}LogGroup`, {
                    logGroupName: `/aws/lambda/synthetic-supabase-app-${environment}-${funcName}`,
                    retention: logRetention,
                    removalPolicy: cdk.RemovalPolicy.DESTROY,
                }),
                bundling: {
                    minify: true,
                    sourceMap: false,
                    target: 'node20',
                    // @aws-sdk/* is provided by the Lambda Node.js managed runtime — no need to bundle
                    externalModules: ['@aws-sdk/*'],
                },
                environment: {
                    SECRETS_ARN: appSecrets.secretArn,
                    ENVIRONMENT: environment,
                    API_GATEWAY_URL: `https://${this.apiGatewayDomain}/api`,
                },
            });
            // Create API Gateway resource for this function
            const resource = this.api.root.addResource(funcName);
            // Add GET method
            resource.addMethod('GET', new apigateway.LambdaIntegration(fn, {
                proxy: true,
            }));
            // Add POST method
            resource.addMethod('POST', new apigateway.LambdaIntegration(fn, {
                proxy: true,
            }));
        }
        // 7. Outputs
        new cdk.CfnOutput(this, 'ApiGatewayUrl', {
            value: `https://${this.apiGatewayDomain}/api`,
            description: 'API Gateway base URL',
            exportName: `${id}-ApiGatewayUrl`,
        });
        new cdk.CfnOutput(this, 'ApiGatewayDomain', {
            value: this.apiGatewayDomain,
            description: 'API Gateway domain (for CloudFront origin)',
            exportName: `${id}-ApiGatewayDomain`,
        });
    }
}
exports.LambdaStack = LambdaStack;
//# sourceMappingURL=data:application/json;base64,eyJ2ZXJzaW9uIjozLCJmaWxlIjoibGFtYmRhLXN0YWNrLmpzIiwic291cmNlUm9vdCI6IiIsInNvdXJjZXMiOlsibGFtYmRhLXN0YWNrLnRzIl0sIm5hbWVzIjpbXSwibWFwcGluZ3MiOiI7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7OztBQUFBLGlEQUFtQztBQUNuQywrREFBaUQ7QUFDakQscUVBQStEO0FBQy9ELHVFQUF5RDtBQUN6RCwrRUFBaUU7QUFDakUseURBQTJDO0FBQzNDLDJEQUE2QztBQUU3Qyx1Q0FBeUI7QUFDekIsMkNBQTZCO0FBTTdCLE1BQWEsV0FBWSxTQUFRLEdBQUcsQ0FBQyxLQUFLO0lBQ3hCLEdBQUcsQ0FBcUI7SUFDeEIsZ0JBQWdCLENBQVM7SUFFekMsWUFBWSxLQUFnQixFQUFFLEVBQVUsRUFBRSxLQUF1QjtRQUMvRCxLQUFLLENBQUMsS0FBSyxFQUFFLEVBQUUsRUFBRSxLQUFLLENBQUMsQ0FBQztRQUV4QixNQUFNLEVBQUUsV0FBVyxFQUFFLEdBQUcsS0FBSyxDQUFDO1FBRTlCLDRDQUE0QztRQUM1QyxNQUFNLFVBQVUsR0FBRyxjQUFjLENBQUMsTUFBTSxDQUFDLGdCQUFnQixDQUN2RCxJQUFJLEVBQ0osWUFBWSxFQUNaLDBCQUEwQixXQUFXLFVBQVUsQ0FDaEQsQ0FBQztRQUVGLDBGQUEwRjtRQUMxRixNQUFNLFVBQVUsR0FBRyxJQUFJLEdBQUcsQ0FBQyxJQUFJLENBQUMsSUFBSSxFQUFFLHFCQUFxQixFQUFFO1lBQzNELFNBQVMsRUFBRSxJQUFJLEdBQUcsQ0FBQyxnQkFBZ0IsQ0FBQyxzQkFBc0IsQ0FBQztZQUMzRCxlQUFlLEVBQUU7Z0JBQ2YsR0FBRyxDQUFDLGFBQWEsQ0FBQyx3QkFBd0IsQ0FDeEMsMENBQTBDLENBQzNDO2FBQ0Y7U0FDRixDQUFDLENBQUM7UUFFSCxvQ0FBb0M7UUFDcEMsVUFBVSxDQUFDLFNBQVMsQ0FBQyxVQUFVLENBQUMsQ0FBQztRQUVqQyxpRkFBaUY7UUFDakYsTUFBTSxRQUFRLEdBQUcsSUFBSSxJQUFJLENBQUMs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QUNaLENBQUMsQ0FDSCxDQUFDO1lBRUYsa0JBQWtCO1lBQ2xCLFFBQVEsQ0FBQyxTQUFTLENBQ2hCLE1BQU0sRUFDTixJQUFJLFVBQVUsQ0FBQyxpQkFBaUIsQ0FBQyxFQUFFLEVBQUU7Z0JBQ25DLEtBQUssRUFBRSxJQUFJO2FBQ1osQ0FBQyxDQUNILENBQUM7UUFDSixDQUFDO1FBRUQsYUFBYTtRQUNiLElBQUksR0FBRyxDQUFDLFNBQVMsQ0FBQyxJQUFJLEVBQUUsZUFBZSxFQUFFO1lBQ3ZDLEtBQUssRUFBRSxXQUFXLElBQUksQ0FBQyxnQkFBZ0IsTUFBTTtZQUM3QyxXQUFXLEVBQUUsc0JBQXNCO1lBQ25DLFVBQVUsRUFBRSxHQUFHLEVBQUUsZ0JBQWdCO1NBQ2xDLENBQUMsQ0FBQztRQUVILElBQUksR0FBRyxDQUFDLFNBQVMsQ0FBQyxJQUFJLEVBQUUsa0JBQWtCLEVBQUU7WUFDMUMsS0FBSyxFQUFFLElBQUksQ0FBQyxnQkFBZ0I7WUFDNUIsV0FBVyxFQUFFLDRDQUE0QztZQUN6RCxVQUFVLEVBQUUsR0FBRyxFQUFFLG1CQUFtQjtTQUNyQyxDQUFDLENBQUM7SUFDTCxDQUFDO0NBQ0Y7QUFwSkQsa0NBb0pDIiwic291cmNlc0NvbnRlbnQiOlsiaW1wb3J0ICogYXMgY2RrIGZyb20gJ2F3cy1jZGstbGliJztcbmltcG9ydCAqIGFzIGxhbWJkYSBmcm9tICdhd3MtY2RrLWxpYi9hd3MtbGFtYmRhJztcbmltcG9ydCB7IE5vZGVqc0Z1bmN0aW9uIH0gZnJvbSAnYXdzLWNkay1saWIvYXdzLWxhbWJkYS1ub2RlanMnO1xuaW1wb3J0ICogYXMgYXBpZ2F0ZXdheSBmcm9tICdhd3MtY2RrLWxpYi9hd3MtYXBpZ2F0ZXdheSc7XG5pbXBvcnQgKiBhcyBzZWNyZXRzbWFuYWdlciBmcm9tICdhd3MtY2RrLWxpYi9hd3Mtc2VjcmV0c21hbmFnZXInO1xuaW1wb3J0ICogYXMgaWFtIGZyb20gJ2F3cy1jZGstbGliL2F3cy1pYW0nO1xuaW1wb3J0ICogYXMgbG9ncyBmcm9tICdhd3MtY2RrLWxpYi9hd3MtbG9ncyc7XG5pbXBvcnQgeyBDb25zdHJ1Y3QgfSBmcm9tICdjb25zdHJ1Y3RzJztcbmltcG9ydCAqIGFzIGZzIGZyb20gJ2ZzJztcbmltcG9ydCAqIGFzIHBhdGggZnJvbSAncGF0aCc7XG5cbmV4cG9ydCBpbnRlcmZhY2UgTGFtYmRhU3RhY2tQcm9wcyBleHRlbmRzIGNkay5TdGFja1Byb3BzIHtcbiAgZW52aXJvbm1lbnQ6IHN0cmluZztcbn1cblxuZXhwb3J0IGNsYXNzIExhbWJkYVN0YWNrIGV4dGVuZHMgY2RrLlN0YWNrIHtcbiAgcHVibGljIHJlYWRvbmx5IGFwaTogYXBpZ2F0ZXdheS5SZXN0QXBpO1xuICBwdWJsaWMgcmVhZG9ubHkgYXBpR2F0ZXdheURvbWFpbjogc3RyaW5nO1xuXG4gIGNvbnN0cnVjdG9yKHNjb3BlOiBDb25zdHJ1Y3QsIGlkOiBzdHJpbmcsIHByb3BzOiBMYW1iZGFTdGFja1Byb3BzKSB7XG4gICAgc3VwZXIoc2NvcGUsIGlkLCBwcm9wcyk7XG5cbiAgICBjb25zdCB7IGVudmlyb25tZW50IH0gPSBwcm9wcztcblxuICAgIC8vIDEuIFJlZmVyZW5jZSBzZWNyZXRzIGZyb20gU2VjcmV0cyBNYW5hZ2VyXG4gICAgY29uc3QgYXBwU2VjcmV0cyA9IHNlY3JldHNtYW5hZ2VyLlNlY3JldC5mcm9tU2VjcmV0TmFtZVYyKFxuICAgICAgdGhpcyxcbiAgICAgICdBcHBTZWNyZXRzJyxcbiAgICAgIGBzeW50aGV0aWMtc3VwYWJhc2UtYXBwLyR7ZW52aXJvbm1lbnR9L3NlY3JldHNgXG4gICAgKTtcblxuICAgIC8vIDIuIENyZWF0ZSBMYW1iZGEgZXhlY3V0aW9uIHJvbGUgd2l0aCBBV1NMYW1iZGFCYXNpY0V4ZWN1dGlvblJvbGUgKyBTZWNyZXRzIE1hbmFnZXIgcmVhZFxuICAgIGNvbnN0IGxhbWJkYVJvbGUgPSBuZXcgaWFtLlJvbGUodGhpcywgJ0xhbWJkYUV4ZWN1dGlvblJvbGUnLCB7XG4gICAgICBhc3N1bWVkQnk6IG5ldyBpYW0uU2VydmljZVByaW5jaXBhbCgnbGFtYmRhLmFtYXpvbmF3cy5jb20nKSxcbiAgICAgIG1hbmFnZWRQb2xpY2llczogW1xuICAgICAgICBpYW0uTWFuYWdlZFBvbGljeS5mcm9tQXdzTWFuYWdlZFBvbGljeU5hbWUoXG4gICAgICAgICAgJ3NlcnZpY2Utcm9sZS9BV1NMYW1iZGFCYXNpY0V4ZWN1dGlvblJvbGUnXG4gICAgICAgICksXG4gICAgICBdLFxuICAgIH0pO1xuXG4gICAgLy8gR3JhbnQgU2VjcmV0cyBNYW5hZ2VyIHJlYWQgYWNjZXNzXG4gICAgYXBwU2VjcmV0cy5ncmFudFJlYWQobGFtYmRhUm9sZSk7XG5cbiAgICAvLyA0LiBDcmVhdGUgQVBJIEdhdGV3YXkgUmVzdEFwaSB3aXRoIHN0YWdlIFwiYXBpXCIsIENsb3VkV2F0Y2ggbG9nZ2luZywgdGhyb3R0bGluZ1xuICAgIGNvbnN0IGxvZ0dyb3VwID0gbmV3IGxvZ3MuTG9nR3JvdXAodGhpcywgJ0FwaUdhdGV3YXlBY2Nlc3NMb2dzJywge1xuICAgICAgcmV0ZW50aW9uOlxuICAgICAgICBlbnZpcm9ubWVudCA9PT0gJ3Byb2QnXG4gICAgICAgICAgPyBsb2dzLlJldGVudGlvbkRheXMuVEVOX1lFQVJTXG4gICAgICAgICAgOiBsb2dzLlJldGVudGlvbkRheXMuT05FX1dFRUssXG4gICAgICByZW1vdmFsUG9saWN5OiBjZGsuUmVtb3ZhbFBvbGljeS5ERVNUUk9ZLFxuICAgIH0pO1xuXG4gICAgdGhpcy5hcGkgPSBuZXcgYXBpZ2F0ZXdheS5SZXN0QXBpKHRoaXMsICdBcHBBcGknLCB7XG4gICAgICByZXN0QXBpTmFtZTogYHN5bnRoZXRpYy1zdXBhYmFzZS1hcHAtJHtlbnZpcm9ubWVudH1gLFxuICAgICAgZGVzY3JpcHRpb246IGBBUEkgR2F0ZXdheSBmb3Igc3ludGhldGljLXN1cGFiYXNlLWFwcCAoJHtlbnZpcm9ubWVudH0pYCxcbiAgICAgIGRlcGxveU9wdGlvbnM6IHtcbiAgICAgICAgc3RhZ2VOYW1lOiAnYXBpJyxcbiAgICAgICAgYWNjZXNzTG9nRGVzdGluYXRpb246IG5ldyBhcGlnYXRld2F5LkxvZ0dyb3VwTG9nRGVzdGluYXRpb24obG9nR3JvdXApLFxuICAgICAgICBhY2Nlc3NMb2dGb3JtYXQ6IGFwaWdhdGV3YXkuQWNjZXNzTG9nRm9ybWF0Lmpzb25XaXRoU3RhbmRhcmRGaWVsZHMoKSxcbiAgICAgICAgbG9nZ2luZ0xldmVsOiBhcGlnYXRld2F5Lk1ldGhvZExvZ2dpbmdMZXZlbC5JTkZPLFxuICAgICAgICBkYXRhVHJhY2VFbmFibGVkOiBmYWxzZSxcbiAgICAgICAgdGhyb3R0bGluZ1JhdGVMaW1pdDogMTAwLFxuICAgICAgICB0aHJvdHRsaW5nQnVyc3RMaW1pdDogMjAwLFxuICAgICAgfSxcbiAgICAgIC8vIE5vIENPUlMgY29uZmlnIG5lZWRlZCDigJQgQ2xvdWRGcm9udCBwcm94aWVzIC9hcGkvKiB0byBhdm9pZCBjcm9zcy1vcmlnaW4gaXNzdWVzXG4gICAgfSk7XG5cbiAgICB0aGlzLmFwaUdhdGV3YXlEb21haW4gPSBgJHt0aGlzLmFwaS5yZXN0QXBpSWR9LmV4ZWN1dGUtYXBpLiR7dGhpcy5yZWdpb259LmFtYXpvbmF3cy5jb21gO1xuXG4gICAgLy8gNS4gQXV0by1kaXNjb3ZlciBmdW5jdGlvbnMgZnJvbSBsYW1iZGEvIGRpcmVjdG9yeVxuICAgIC8vIHJlcG9Sb290IGlzIHRoZSBwYXJlbnQgb2YgdGhlIGluZnJhLyBkaXJlY3Rvcnkg4oCUIG11c3QgYmUgdGhlIHByb2plY3RSb290IHNvXG4gICAgLy8gTm9kZWpzRnVuY3Rpb24gY2FuIGxvY2F0ZSBsYW1iZGEvIGVudHJ5IGZpbGVzIHRoYXQgbGl2ZSBvdXRzaWRlIGluZnJhL1xuICAgIGNvbnN0IHJlcG9Sb290ID0gcGF0aC5qb2luKF9fZGlybmFtZSwgJy4uJywgJy4uJywgJy4uJyk7XG4gICAgY29uc3QgbGFtYmRhRGlyID0gcGF0aC5qb2luKHJlcG9Sb290LCAnbGFtYmRhJyk7XG4gICAgY29uc3QgZnVuY3Rpb25EaXJzID0gZnNcbiAgICAgIC5yZWFkZGlyU3luYyhsYW1iZGFEaXIsIHsgd2l0aEZpbGVUeXBlczogdHJ1ZSB9KVxuICAgICAgLmZpbHRlcigoZW50cnkpID0+IGVudHJ5LmlzRGlyZWN0b3J5KCkpXG4gICAgICAubWFwKChlbnRyeSkgPT4gZW50cnkubmFtZSk7XG5cbiAgICAvLyBMb2cgcmV0ZW50aW9uIGJhc2VkIG9uIGVudmlyb25tZW50XG4gICAgY29uc3QgbG9nUmV0ZW50aW9uID1cbiAgICAgIGVudmlyb25tZW50ID09PSAncHJvZCdcbiAgICAgICAgPyBsb2dzLlJldGVudGlvbkRheXMuVEVOX1lFQVJTXG4gICAgICAgIDogbG9ncy5SZXRlbnRpb25EYXlzLk9ORV9XRUVLO1xuXG4gICAgLy8gNi4gRm9yIGVhY2ggZnVuY3Rpb246IE5vZGVqc0Z1bmN0aW9uIHdpdGggZXNidWlsZCBidW5kbGluZywgQVBJIEdhdGV3YXkgcmVzb3VyY2UgKyBtZXRob2RzXG4gICAgZm9yIChjb25zdCBmdW5jTmFtZSBvZiBmdW5jdGlvbkRpcnMpIHtcbiAgICAgIGNvbnN0IGZ1bmN0aW9uRW50cnkgPSBwYXRoLmpvaW4obGFtYmRhRGlyLCBmdW5jTmFtZSwgJ2luZGV4LnRzJyk7XG5cbiAgICAgIC8vIFNraXAgaWYgbm8gaW5kZXgudHMgZW50cnkgcG9pbnQgZXhpc3RzXG4gICAgICBpZiAoIWZzLmV4aXN0c1N5bmMoZnVuY3Rpb25FbnRyeSkpIHtcbiAgICAgICAgY29udGludWU7XG4gICAgICB9XG5cbiAgICAgIC8vIFNhbml0aXNlIG5hbWUgZm9yIENESyBsb2dpY2FsIElEczogcmVwbGFjZSBub24tYWxwaGFudW1lcmljIHdpdGggJy0nLCB0aGVuIFBhc2NhbENhc2VcbiAgICAgIGNvbnN0IGxvZ2ljYWxJZCA9IGZ1bmNOYW1lXG4gICAgICAgIC5zcGxpdCgvW15hLXpBLVowLTldKy8pXG4gICAgICAgIC5tYXAoKHBhcnQpID0+IHBhcnQuY2hhckF0KDApLnRvVXBwZXJDYXNlKCkgKyBwYXJ0LnNsaWNlKDEpKVxuICAgICAgICAuam9pbignJyk7XG5cbiAgICAgIGNvbnN0IGZuID0gbmV3IE5vZGVqc0Z1bmN0aW9uKHRoaXMsIGAke2xvZ2ljYWxJZH1GdW5jdGlvbmAsIHtcbiAgICAgICAgZnVuY3Rpb25OYW1lOiBgc3ludGhldGljLXN1cGFiYXNlLWFwcC0ke2Vudmlyb25tZW50fS0ke2Z1bmNOYW1lfWAsXG4gICAgICAgIHJ1bnRpbWU6IGxhbWJkYS5SdW50aW1lLk5PREVKU19MQVRFU1QsXG4gICAgICAgIHRpbWVvdXQ6IGNkay5EdXJhdGlvbi5zZWNvbmRzKDMwKSxcbiAgICAgICAgbWVtb3J5U2l6ZTogNTEyLFxuICAgICAgICByb2xlOiBsYW1iZGFSb2xlLFxuICAgICAgICBlbnRyeTogZnVuY3Rpb25FbnRyeSxcbiAgICAgICAgaGFuZGxlcjogJ2hhbmRsZXInLFxuICAgICAgICAvLyBwcm9qZWN0Um9vdCBtdXN0IGNvdmVyIGJvdGggaW5mcmEvIGFuZCBsYW1iZGEvIOKAlCB1c2UgdGhlIHJlcG8gcm9vdFxuICAgICAgICBwcm9qZWN0Um9vdDogcmVwb1Jvb3QsXG4gICAgICAgIGxvZ0dyb3VwOiBuZXcgbG9ncy5Mb2dHcm91cCh0aGlzLCBgJHtsb2dpY2FsSWR9TG9nR3JvdXBgLCB7XG4gICAgICAgICAgbG9nR3JvdXBOYW1lOiBgL2F3cy9sYW1iZGEvc3ludGhldGljLXN1cGFiYXNlLWFwcC0ke2Vudmlyb25tZW50fS0ke2Z1bmNOYW1lfWAsXG4gICAgICAgICAgcmV0ZW50aW9uOiBsb2dSZXRlbnRpb24sXG4gICAgICAgICAgcmVtb3ZhbFBvbGljeTogY2RrLlJlbW92YWxQb2xpY3kuREVTVFJPWSxcbiAgICAgICAgfSksXG4gICAgICAgIGJ1bmRsaW5nOiB7XG4gICAgICAgICAgbWluaWZ5OiB0cnVlLFxuICAgICAgICAgIHNvdXJjZU1hcDogZmFsc2UsXG4gICAgICAgICAgdGFyZ2V0OiAnbm9kZTIwJyxcbiAgICAgICAgICAvLyBAYXdzLXNkay8qIGlzIHByb3ZpZGVkIGJ5IHRoZSBMYW1iZGEgTm9kZS5qcyBtYW5hZ2VkIHJ1bnRpbWUg4oCUIG5vIG5lZWQgdG8gYnVuZGxlXG4gICAgICAgICAgZXh0ZXJuYWxNb2R1bGVzOiBbJ0Bhd3Mtc2RrLyonXSxcbiAgICAgICAgfSxcbiAgICAgICAgZW52aXJvbm1lbnQ6IHtcbiAgICAgICAgICBTRUNSRVRTX0FSTjogYXBwU2VjcmV0cy5zZWNyZXRBcm4sXG4gICAgICAgICAgRU5WSVJPTk1FTlQ6IGVudmlyb25tZW50LFxuICAgICAgICAgIEFQSV9HQVRFV0FZX1VSTDogYGh0dHBzOi8vJHt0aGlzLmFwaUdhdGV3YXlEb21haW59L2FwaWAsXG4gICAgICAgIH0sXG4gICAgICB9KTtcblxuICAgICAgLy8gQ3JlYXRlIEFQSSBHYXRld2F5IHJlc291cmNlIGZvciB0aGlzIGZ1bmN0aW9uXG4gICAgICBjb25zdCByZXNvdXJjZSA9IHRoaXMuYXBpLnJvb3QuYWRkUmVzb3VyY2UoZnVuY05hbWUpO1xuXG4gICAgICAvLyBBZGQgR0VUIG1ldGhvZFxuICAgICAgcmVzb3VyY2UuYWRkTWV0aG9kKFxuICAgICAgICAnR0VUJyxcbiAgICAgICAgbmV3IGFwaWdhdGV3YXkuTGFtYmRhSW50ZWdyYXRpb24oZm4sIHtcbiAgICAgICAgICBwcm94eTogdHJ1ZSxcbiAgICAgICAgfSlcbiAgICAgICk7XG5cbiAgICAgIC8vIEFkZCBQT1NUIG1ldGhvZFxuICAgICAgcmVzb3VyY2UuYWRkTWV0aG9kKFxuICAgICAgICAnUE9TVCcsXG4gICAgICAgIG5ldyBhcGlnYXRld2F5LkxhbWJkYUludGVncmF0aW9uKGZuLCB7XG4gICAgICAgICAgcHJveHk6IHRydWUsXG4gICAgICAgIH0pXG4gICAgICApO1xuICAgIH1cblxuICAgIC8vIDcuIE91dHB1dHNcbiAgICBuZXcgY2RrLkNmbk91dHB1dCh0aGlzLCAnQXBpR2F0ZXdheVVybCcsIHtcbiAgICAgIHZhbHVlOiBgaHR0cHM6Ly8ke3RoaXMuYXBpR2F0ZXdheURvbWFpbn0vYXBpYCxcbiAgICAgIGRlc2NyaXB0aW9uOiAnQVBJIEdhdGV3YXkgYmFzZSBVUkwnLFxuICAgICAgZXhwb3J0TmFtZTogYCR7aWR9LUFwaUdhdGV3YXlVcmxgLFxuICAgIH0pO1xuXG4gICAgbmV3IGNkay5DZm5PdXRwdXQodGhpcywgJ0FwaUdhdGV3YXlEb21haW4nLCB7XG4gICAgICB2YWx1ZTogdGhpcy5hcGlHYXRld2F5RG9tYWluLFxuICAgICAgZGVzY3JpcHRpb246ICdBUEkgR2F0ZXdheSBkb21haW4gKGZvciBDbG91ZEZyb250IG9yaWdpbiknLFxuICAgICAgZXhwb3J0TmFtZTogYCR7aWR9LUFwaUdhdGV3YXlEb21haW5gLFxuICAgIH0pO1xuICB9XG59XG4iXX0=