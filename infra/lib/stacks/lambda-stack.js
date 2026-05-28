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
        const isProd = environment === 'prod';
        // 1. Reference existing secret in Secrets Manager
        const appSecrets = secretsmanager.Secret.fromSecretNameV2(this, 'AppSecrets', `synthetic-supabase-app/${environment}/secrets`);
        // 2. Lambda execution role with AWSLambdaBasicExecutionRole + Secrets Manager read
        const lambdaRole = new iam.Role(this, 'LambdaExecutionRole', {
            assumedBy: new iam.ServicePrincipal('lambda.amazonaws.com'),
            managedPolicies: [
                iam.ManagedPolicy.fromAwsManagedPolicyName('service-role/AWSLambdaBasicExecutionRole'),
            ],
        });
        // Allow Lambda to read the secret
        appSecrets.grantRead(lambdaRole);
        // 3. Log retention: 10 years for prod, 1 week for non-prod
        const logRetention = isProd
            ? logs.RetentionDays.TEN_YEARS
            : logs.RetentionDays.ONE_WEEK;
        // 4. Create API Gateway RestApi with stage "api", CloudWatch logging, throttling
        const logGroup = new logs.LogGroup(this, 'ApiGatewayAccessLogs', {
            retention: logRetention,
            removalPolicy: isProd ? cdk.RemovalPolicy.RETAIN : cdk.RemovalPolicy.DESTROY,
        });
        this.api = new apigateway.RestApi(this, 'RestApi', {
            restApiName: `synthetic-supabase-app-${environment}`,
            description: `API for synthetic-supabase-app (${environment})`,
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
        // 5. Auto-discover Lambda functions from lambda/ directory
        // __dirname is infra/lib/stacks — go up 3 levels to reach repo root, then into lambda/
        const repoRoot = path.join(__dirname, '..', '..', '..');
        const lambdaRootDir = path.join(repoRoot, 'lambda');
        const functionDirs = fs
            .readdirSync(lambdaRootDir, { withFileTypes: true })
            .filter((entry) => entry.isDirectory())
            .map((entry) => entry.name);
        // 6. For each function: create NodejsFunction + API Gateway resource + POST/GET methods
        for (const fnDir of functionDirs) {
            const entryFile = path.join(lambdaRootDir, fnDir, 'index.ts');
            // Skip if no index.ts entry point
            if (!fs.existsSync(entryFile)) {
                continue;
            }
            // Convert kebab-case dir name to PascalCase for CDK IDs (e.g. hello-world → HelloWorld)
            const pascalName = fnDir
                .split('-')
                .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
                .join('');
            const fn = new aws_lambda_nodejs_1.NodejsFunction(this, `Fn${pascalName}`, {
                functionName: `synthetic-supabase-app-${environment}-${fnDir}`,
                runtime: lambda.Runtime.NODEJS_LATEST,
                timeout: cdk.Duration.seconds(30),
                memorySize: 512,
                entry: entryFile,
                handler: 'handler',
                role: lambdaRole,
                // projectRoot must encompass the entry file — set to repo root so lambda/ is included
                projectRoot: repoRoot,
                bundling: {
                    minify: true,
                    sourceMap: false,
                    target: 'es2022',
                    externalModules: [
                        // aws-sdk v3 is available in the Lambda runtime
                        '@aws-sdk/client-secrets-manager',
                    ],
                },
                environment: {
                    SECRETS_ARN: appSecrets.secretArn,
                    ENVIRONMENT: environment,
                    API_GATEWAY_URL: `https://${this.apiGatewayDomain}/api`,
                },
            });
            // Create API Gateway resource from the function directory name
            // e.g. hello-world → /hello-world
            const resource = this.api.root.addResource(fnDir);
            // Add GET and POST methods
            resource.addMethod('GET', new apigateway.LambdaIntegration(fn));
            resource.addMethod('POST', new apigateway.LambdaIntegration(fn));
        }
        // Outputs
        new cdk.CfnOutput(this, 'ApiGatewayUrl', {
            value: `https://${this.apiGatewayDomain}/api`,
            description: 'API Gateway base URL',
            exportName: `${id}-ApiGatewayUrl`,
        });
        new cdk.CfnOutput(this, 'ApiGatewayDomain', {
            value: this.apiGatewayDomain,
            description: 'API Gateway domain (no scheme)',
            exportName: `${id}-ApiGatewayDomain`,
        });
    }
}
exports.LambdaStack = LambdaStack;
//# sourceMappingURL=data:application/json;base64,eyJ2ZXJzaW9uIjozLCJmaWxlIjoibGFtYmRhLXN0YWNrLmpzIiwic291cmNlUm9vdCI6IiIsInNvdXJjZXMiOlsibGFtYmRhLXN0YWNrLnRzIl0sIm5hbWVzIjpbXSwibWFwcGluZ3MiOiI7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7OztBQUFBLGlEQUFtQztBQUNuQywrREFBaUQ7QUFDakQscUVBQStEO0FBQy9ELHVFQUF5RDtBQUN6RCwrRUFBaUU7QUFDakUseURBQTJDO0FBQzNDLDJEQUE2QztBQUU3Qyx1Q0FBeUI7QUFDekIsMkNBQTZCO0FBTTdCLE1BQWEsV0FBWSxTQUFRLEdBQUcsQ0FBQyxLQUFLO0lBQ3hCLEdBQUcsQ0FBcUI7SUFDeEIsZ0JBQWdCLENBQVM7SUFFekMsWUFBWSxLQUFnQixFQUFFLEVBQVUsRUFBRSxLQUF1QjtRQUMvRCxLQUFLLENBQUMsS0FBSyxFQUFFLEVBQUUsRUFBRSxLQUFLLENBQUMsQ0FBQztRQUV4QixNQUFNLEVBQUUsV0FBVyxFQUFFLEdBQUcsS0FBSyxDQUFDO1FBQzlCLE1BQU0sTUFBTSxHQUFHLFdBQVcsS0FBSyxNQUFNLENBQUM7UUFFdEMsa0RBQWtEO1FBQ2xELE1BQU0sVUFBVSxHQUFHLGNBQWMsQ0FBQyxNQUFNLENBQUMsZ0JBQWdCLENBQ3ZELElBQUksRUFDSixZQUFZLEVBQ1osMEJBQTBCLFdBQVcsVUFBVSxDQUNoRCxDQUFDO1FBRUYsbUZBQW1GO1FBQ25GLE1BQU0sVUFBVSxHQUFHLElBQUksR0FBRyxDQUFDLElBQUksQ0FBQyxJQUFJLEVBQUUscUJBQXFCLEVBQUU7WUFDM0QsU0FBUyxFQUFFLElBQUksR0FBRyxDQUFDLGdCQUFnQixDQUFDLHNCQUFzQixDQUFDO1lBQzNELGVBQWUsRUFBRTtnQkFDZixHQUFHLENBQUMsYUFBYSxDQUFDLHdCQUF3QixDQUFDLDBDQUEwQyxDQUFDO2FBQ3ZGO1NBQ0YsQ0FBQyxDQUFDO1FBRUgsa0NBQWtDO1FBQ2xDLFVBQVUsQ0FBQyxTQUFTLENBQUMsVUFBVSxDQUFDLENBQUM7UUFFakMsMkRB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LEVBQUUsc0JBQXNCO1lBQ25DLFVBQVUsRUFBRSxHQUFHLEVBQUUsZ0JBQWdCO1NBQ2xDLENBQUMsQ0FBQztRQUVILElBQUksR0FBRyxDQUFDLFNBQVMsQ0FBQyxJQUFJLEVBQUUsa0JBQWtCLEVBQUU7WUFDMUMsS0FBSyxFQUFFLElBQUksQ0FBQyxnQkFBZ0I7WUFDNUIsV0FBVyxFQUFFLGdDQUFnQztZQUM3QyxVQUFVLEVBQUUsR0FBRyxFQUFFLG1CQUFtQjtTQUNyQyxDQUFDLENBQUM7SUFDTCxDQUFDO0NBQ0Y7QUFoSUQsa0NBZ0lDIiwic291cmNlc0NvbnRlbnQiOlsiaW1wb3J0ICogYXMgY2RrIGZyb20gJ2F3cy1jZGstbGliJztcbmltcG9ydCAqIGFzIGxhbWJkYSBmcm9tICdhd3MtY2RrLWxpYi9hd3MtbGFtYmRhJztcbmltcG9ydCB7IE5vZGVqc0Z1bmN0aW9uIH0gZnJvbSAnYXdzLWNkay1saWIvYXdzLWxhbWJkYS1ub2RlanMnO1xuaW1wb3J0ICogYXMgYXBpZ2F0ZXdheSBmcm9tICdhd3MtY2RrLWxpYi9hd3MtYXBpZ2F0ZXdheSc7XG5pbXBvcnQgKiBhcyBzZWNyZXRzbWFuYWdlciBmcm9tICdhd3MtY2RrLWxpYi9hd3Mtc2VjcmV0c21hbmFnZXInO1xuaW1wb3J0ICogYXMgaWFtIGZyb20gJ2F3cy1jZGstbGliL2F3cy1pYW0nO1xuaW1wb3J0ICogYXMgbG9ncyBmcm9tICdhd3MtY2RrLWxpYi9hd3MtbG9ncyc7XG5pbXBvcnQgeyBDb25zdHJ1Y3QgfSBmcm9tICdjb25zdHJ1Y3RzJztcbmltcG9ydCAqIGFzIGZzIGZyb20gJ2ZzJztcbmltcG9ydCAqIGFzIHBhdGggZnJvbSAncGF0aCc7XG5cbmV4cG9ydCBpbnRlcmZhY2UgTGFtYmRhU3RhY2tQcm9wcyBleHRlbmRzIGNkay5TdGFja1Byb3BzIHtcbiAgZW52aXJvbm1lbnQ6IHN0cmluZztcbn1cblxuZXhwb3J0IGNsYXNzIExhbWJkYVN0YWNrIGV4dGVuZHMgY2RrLlN0YWNrIHtcbiAgcHVibGljIHJlYWRvbmx5IGFwaTogYXBpZ2F0ZXdheS5SZXN0QXBpO1xuICBwdWJsaWMgcmVhZG9ubHkgYXBpR2F0ZXdheURvbWFpbjogc3RyaW5nO1xuXG4gIGNvbnN0cnVjdG9yKHNjb3BlOiBDb25zdHJ1Y3QsIGlkOiBzdHJpbmcsIHByb3BzOiBMYW1iZGFTdGFja1Byb3BzKSB7XG4gICAgc3VwZXIoc2NvcGUsIGlkLCBwcm9wcyk7XG5cbiAgICBjb25zdCB7IGVudmlyb25tZW50IH0gPSBwcm9wcztcbiAgICBjb25zdCBpc1Byb2QgPSBlbnZpcm9ubWVudCA9PT0gJ3Byb2QnO1xuXG4gICAgLy8gMS4gUmVmZXJlbmNlIGV4aXN0aW5nIHNlY3JldCBpbiBTZWNyZXRzIE1hbmFnZXJcbiAgICBjb25zdCBhcHBTZWNyZXRzID0gc2VjcmV0c21hbmFnZXIuU2VjcmV0LmZyb21TZWNyZXROYW1lVjIoXG4gICAgICB0aGlzLFxuICAgICAgJ0FwcFNlY3JldHMnLFxuICAgICAgYHN5bnRoZXRpYy1zdXBhYmFzZS1hcHAvJHtlbnZpcm9ubWVudH0vc2VjcmV0c2BcbiAgICApO1xuXG4gICAgLy8gMi4gTGFtYmRhIGV4ZWN1dGlvbiByb2xlIHdpdGggQVdTTGFtYmRhQmFzaWNFeGVjdXRpb25Sb2xlICsgU2VjcmV0cyBNYW5hZ2VyIHJlYWRcbiAgICBjb25zdCBsYW1iZGFSb2xlID0gbmV3IGlhbS5Sb2xlKHRoaXMsICdMYW1iZGFFeGVjdXRpb25Sb2xlJywge1xuICAgICAgYXNzdW1lZEJ5OiBuZXcgaWFtLlNlcnZpY2VQcmluY2lwYWwoJ2xhbWJkYS5hbWF6b25hd3MuY29tJyksXG4gICAgICBtYW5hZ2VkUG9saWNpZXM6IFtcbiAgICAgICAgaWFtLk1hbmFnZWRQb2xpY3kuZnJvbUF3c01hbmFnZWRQb2xpY3lOYW1lKCdzZXJ2aWNlLXJvbGUvQVdTTGFtYmRhQmFzaWNFeGVjdXRpb25Sb2xlJyksXG4gICAgICBdLFxuICAgIH0pO1xuXG4gICAgLy8gQWxsb3cgTGFtYmRhIHRvIHJlYWQgdGhlIHNlY3JldFxuICAgIGFwcFNlY3JldHMuZ3JhbnRSZWFkKGxhbWJkYVJvbGUpO1xuXG4gICAgLy8gMy4gTG9nIHJldGVudGlvbjogMTAgeWVhcnMgZm9yIHByb2QsIDEgd2VlayBmb3Igbm9uLXByb2RcbiAgICBjb25zdCBsb2dSZXRlbnRpb24gPSBpc1Byb2RcbiAgICAgID8gbG9ncy5SZXRlbnRpb25EYXlzLlRFTl9ZRUFSU1xuICAgICAgOiBsb2dzLlJldGVudGlvbkRheXMuT05FX1dFRUs7XG5cbiAgICAvLyA0LiBDcmVhdGUgQVBJIEdhdGV3YXkgUmVzdEFwaSB3aXRoIHN0YWdlIFwiYXBpXCIsIENsb3VkV2F0Y2ggbG9nZ2luZywgdGhyb3R0bGluZ1xuICAgIGNvbnN0IGxvZ0dyb3VwID0gbmV3IGxvZ3MuTG9nR3JvdXAodGhpcywgJ0FwaUdhdGV3YXlBY2Nlc3NMb2dzJywge1xuICAgICAgcmV0ZW50aW9uOiBsb2dSZXRlbnRpb24sXG4gICAgICByZW1vdmFsUG9saWN5OiBpc1Byb2QgPyBjZGsuUmVtb3ZhbFBvbGljeS5SRVRBSU4gOiBjZGsuUmVtb3ZhbFBvbGljeS5ERVNUUk9ZLFxuICAgIH0pO1xuXG4gICAgdGhpcy5hcGkgPSBuZXcgYXBpZ2F0ZXdheS5SZXN0QXBpKHRoaXMsICdSZXN0QXBpJywge1xuICAgICAgcmVzdEFwaU5hbWU6IGBzeW50aGV0aWMtc3VwYWJhc2UtYXBwLSR7ZW52aXJvbm1lbnR9YCxcbiAgICAgIGRlc2NyaXB0aW9uOiBgQVBJIGZvciBzeW50aGV0aWMtc3VwYWJhc2UtYXBwICgke2Vudmlyb25tZW50fSlgLFxuICAgICAgZGVwbG95T3B0aW9uczoge1xuICAgICAgICBzdGFnZU5hbWU6ICdhcGknLFxuICAgICAgICBhY2Nlc3NMb2dEZXN0aW5hdGlvbjogbmV3IGFwaWdhdGV3YXkuTG9nR3JvdXBMb2dEZXN0aW5hdGlvbihsb2dHcm91cCksXG4gICAgICAgIGFjY2Vzc0xvZ0Zvcm1hdDogYXBpZ2F0ZXdheS5BY2Nlc3NMb2dGb3JtYXQuanNvbldpdGhTdGFuZGFyZEZpZWxkcygpLFxuICAgICAgICBsb2dnaW5nTGV2ZWw6IGFwaWdhdGV3YXkuTWV0aG9kTG9nZ2luZ0xldmVsLklORk8sXG4gICAgICAgIGRhdGFUcmFjZUVuYWJsZWQ6IGZhbHNlLFxuICAgICAgICB0aHJvdHRsaW5nUmF0ZUxpbWl0OiAxMDAsXG4gICAgICAgIHRocm90dGxpbmdCdXJzdExpbWl0OiAyMDAsXG4gICAgICB9LFxuICAgICAgLy8gTm8gQ09SUyBjb25maWcgbmVlZGVkIOKAlCBDbG91ZEZyb250IHByb3hpZXMgL2FwaS8qIHRvIGF2b2lkIGNyb3NzLW9yaWdpbiBpc3N1ZXNcbiAgICB9KTtcblxuICAgIHRoaXMuYXBpR2F0ZXdheURvbWFpbiA9IGAke3RoaXMuYXBpLnJlc3RBcGlJZH0uZXhlY3V0ZS1hcGkuJHt0aGlzLnJlZ2lvbn0uYW1hem9uYXdzLmNvbWA7XG5cbiAgICAvLyA1LiBBdXRvLWRpc2NvdmVyIExhbWJkYSBmdW5jdGlvbnMgZnJvbSBsYW1iZGEvIGRpcmVjdG9yeVxuICAgIC8vIF9fZGlybmFtZSBpcyBpbmZyYS9saWIvc3RhY2tzIOKAlCBnbyB1cCAzIGxldmVscyB0byByZWFjaCByZXBvIHJvb3QsIHRoZW4gaW50byBsYW1iZGEvXG4gICAgY29uc3QgcmVwb1Jvb3QgPSBwYXRoLmpvaW4oX19kaXJuYW1lLCAnLi4nLCAnLi4nLCAnLi4nKTtcbiAgICBjb25zdCBsYW1iZGFSb290RGlyID0gcGF0aC5qb2luKHJlcG9Sb290LCAnbGFtYmRhJyk7XG4gICAgY29uc3QgZnVuY3Rpb25EaXJzID0gZnNcbiAgICAgIC5yZWFkZGlyU3luYyhsYW1iZGFSb290RGlyLCB7IHdpdGhGaWxlVHlwZXM6IHRydWUgfSlcbiAgICAgIC5maWx0ZXIoKGVudHJ5KSA9PiBlbnRyeS5pc0RpcmVjdG9yeSgpKVxuICAgICAgLm1hcCgoZW50cnkpID0+IGVudHJ5Lm5hbWUpO1xuXG4gICAgLy8gNi4gRm9yIGVhY2ggZnVuY3Rpb246IGNyZWF0ZSBOb2RlanNGdW5jdGlvbiArIEFQSSBHYXRld2F5IHJlc291cmNlICsgUE9TVC9HRVQgbWV0aG9kc1xuICAgIGZvciAoY29uc3QgZm5EaXIgb2YgZnVuY3Rpb25EaXJzKSB7XG4gICAgICBjb25zdCBlbnRyeUZpbGUgPSBwYXRoLmpvaW4obGFtYmRhUm9vdERpciwgZm5EaXIsICdpbmRleC50cycpO1xuXG4gICAgICAvLyBTa2lwIGlmIG5vIGluZGV4LnRzIGVudHJ5IHBvaW50XG4gICAgICBpZiAoIWZzLmV4aXN0c1N5bmMoZW50cnlGaWxlKSkge1xuICAgICAgICBjb250aW51ZTtcbiAgICAgIH1cblxuICAgICAgLy8gQ29udmVydCBrZWJhYi1jYXNlIGRpciBuYW1lIHRvIFBhc2NhbENhc2UgZm9yIENESyBJRHMgKGUuZy4gaGVsbG8td29ybGQg4oaSIEhlbGxvV29ybGQpXG4gICAgICBjb25zdCBwYXNjYWxOYW1lID0gZm5EaXJcbiAgICAgICAgLnNwbGl0KCctJylcbiAgICAgICAgLm1hcCgocGFydCkgPT4gcGFydC5jaGFyQXQoMCkudG9VcHBlckNhc2UoKSArIHBhcnQuc2xpY2UoMSkpXG4gICAgICAgIC5qb2luKCcnKTtcblxuICAgICAgY29uc3QgZm4gPSBuZXcgTm9kZWpzRnVuY3Rpb24odGhpcywgYEZuJHtwYXNjYWxOYW1lfWAsIHtcbiAgICAgICAgZnVuY3Rpb25OYW1lOiBgc3ludGhldGljLXN1cGFiYXNlLWFwcC0ke2Vudmlyb25tZW50fS0ke2ZuRGlyfWAsXG4gICAgICAgIHJ1bnRpbWU6IGxhbWJkYS5SdW50aW1lLk5PREVKU19MQVRFU1QsXG4gICAgICAgIHRpbWVvdXQ6IGNkay5EdXJhdGlvbi5zZWNvbmRzKDMwKSxcbiAgICAgICAgbWVtb3J5U2l6ZTogNTEyLFxuICAgICAgICBlbnRyeTogZW50cnlGaWxlLFxuICAgICAgICBoYW5kbGVyOiAnaGFuZGxlcicsXG4gICAgICAgIHJvbGU6IGxhbWJkYVJvbGUsXG4gICAgICAgIC8vIHByb2plY3RSb290IG11c3QgZW5jb21wYXNzIHRoZSBlbnRyeSBmaWxlIOKAlCBzZXQgdG8gcmVwbyByb290IHNvIGxhbWJkYS8gaXMgaW5jbHVkZWRcbiAgICAgICAgcHJvamVjdFJvb3Q6IHJlcG9Sb290LFxuICAgICAgICBidW5kbGluZzoge1xuICAgICAgICAgIG1pbmlmeTogdHJ1ZSxcbiAgICAgICAgICBzb3VyY2VNYXA6IGZhbHNlLFxuICAgICAgICAgIHRhcmdldDogJ2VzMjAyMicsXG4gICAgICAgICAgZXh0ZXJuYWxNb2R1bGVzOiBbXG4gICAgICAgICAgICAvLyBhd3Mtc2RrIHYzIGlzIGF2YWlsYWJsZSBpbiB0aGUgTGFtYmRhIHJ1bnRpbWVcbiAgICAgICAgICAgICdAYXdzLXNkay9jbGllbnQtc2VjcmV0cy1tYW5hZ2VyJyxcbiAgICAgICAgICBdLFxuICAgICAgICB9LFxuICAgICAgICBlbnZpcm9ubWVudDoge1xuICAgICAgICAgIFNFQ1JFVFNfQVJOOiBhcHBTZWNyZXRzLnNlY3JldEFybixcbiAgICAgICAgICBFTlZJUk9OTUVOVDogZW52aXJvbm1lbnQsXG4gICAgICAgICAgQVBJX0dBVEVXQVlfVVJMOiBgaHR0cHM6Ly8ke3RoaXMuYXBpR2F0ZXdheURvbWFpbn0vYXBpYCxcbiAgICAgICAgfSxcbiAgICAgIH0pO1xuXG4gICAgICAvLyBDcmVhdGUgQVBJIEdhdGV3YXkgcmVzb3VyY2UgZnJvbSB0aGUgZnVuY3Rpb24gZGlyZWN0b3J5IG5hbWVcbiAgICAgIC8vIGUuZy4gaGVsbG8td29ybGQg4oaSIC9oZWxsby13b3JsZFxuICAgICAgY29uc3QgcmVzb3VyY2UgPSB0aGlzLmFwaS5yb290LmFkZFJlc291cmNlKGZuRGlyKTtcblxuICAgICAgLy8gQWRkIEdFVCBhbmQgUE9TVCBtZXRob2RzXG4gICAgICByZXNvdXJjZS5hZGRNZXRob2QoJ0dFVCcsIG5ldyBhcGlnYXRld2F5LkxhbWJkYUludGVncmF0aW9uKGZuKSk7XG4gICAgICByZXNvdXJjZS5hZGRNZXRob2QoJ1BPU1QnLCBuZXcgYXBpZ2F0ZXdheS5MYW1iZGFJbnRlZ3JhdGlvbihmbikpO1xuICAgIH1cblxuICAgIC8vIE91dHB1dHNcbiAgICBuZXcgY2RrLkNmbk91dHB1dCh0aGlzLCAnQXBpR2F0ZXdheVVybCcsIHtcbiAgICAgIHZhbHVlOiBgaHR0cHM6Ly8ke3RoaXMuYXBpR2F0ZXdheURvbWFpbn0vYXBpYCxcbiAgICAgIGRlc2NyaXB0aW9uOiAnQVBJIEdhdGV3YXkgYmFzZSBVUkwnLFxuICAgICAgZXhwb3J0TmFtZTogYCR7aWR9LUFwaUdhdGV3YXlVcmxgLFxuICAgIH0pO1xuXG4gICAgbmV3IGNkay5DZm5PdXRwdXQodGhpcywgJ0FwaUdhdGV3YXlEb21haW4nLCB7XG4gICAgICB2YWx1ZTogdGhpcy5hcGlHYXRld2F5RG9tYWluLFxuICAgICAgZGVzY3JpcHRpb246ICdBUEkgR2F0ZXdheSBkb21haW4gKG5vIHNjaGVtZSknLFxuICAgICAgZXhwb3J0TmFtZTogYCR7aWR9LUFwaUdhdGV3YXlEb21haW5gLFxuICAgIH0pO1xuICB9XG59XG4iXX0=