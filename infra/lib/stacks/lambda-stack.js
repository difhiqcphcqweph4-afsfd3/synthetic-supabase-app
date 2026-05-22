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
        // -------------------------------------------------------------------------
        // 1. Reference Secrets Manager secret (created externally before deploy)
        // -------------------------------------------------------------------------
        const appSecret = secretsmanager.Secret.fromSecretNameV2(this, 'AppSecrets', `SyntheticSupabaseApp/${environment}/secrets`);
        // -------------------------------------------------------------------------
        // 2. Lambda execution role with AWSLambdaBasicExecutionRole + Secrets read
        // -------------------------------------------------------------------------
        const lambdaRole = new iam.Role(this, 'LambdaExecutionRole', {
            assumedBy: new iam.ServicePrincipal('lambda.amazonaws.com'),
            managedPolicies: [
                iam.ManagedPolicy.fromAwsManagedPolicyName('service-role/AWSLambdaBasicExecutionRole'),
            ],
        });
        // Allow the role to read the secret
        appSecret.grantRead(lambdaRole);
        // -------------------------------------------------------------------------
        // 3. API Gateway RestApi — stage name MUST be "api"
        //    No CORS config needed: CloudFront proxies /api/* to avoid cross-origin issues.
        // -------------------------------------------------------------------------
        const logGroup = new logs.LogGroup(this, 'ApiGatewayAccessLogs', {
            retention: environment === 'prod'
                ? logs.RetentionDays.TEN_YEARS
                : logs.RetentionDays.ONE_WEEK,
            removalPolicy: cdk.RemovalPolicy.RETAIN,
        });
        this.api = new apigateway.RestApi(this, 'RestApi', {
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
            // Disable the default execute-api endpoint if desired; left enabled here
            // so curl/Postman tests work before CloudFront is wired up.
        });
        this.apiGatewayDomain = `${this.api.restApiId}.execute-api.${this.region}.amazonaws.com`;
        // -------------------------------------------------------------------------
        // 4. Auto-discover Lambda functions from lambda/ directory
        //    Each sub-directory is expected to contain an index.ts handler.
        // -------------------------------------------------------------------------
        // projectRoot must be set to the repo root so NodejsFunction/esbuild can
        // resolve entry files that live outside the infra/ package directory.
        const repoRoot = path.join(__dirname, '..', '..', '..');
        const lambdaBaseDir = path.join(repoRoot, 'lambda');
        const functionDirs = fs
            .readdirSync(lambdaBaseDir, { withFileTypes: true })
            .filter((entry) => entry.isDirectory())
            .map((entry) => entry.name);
        for (const fnDir of functionDirs) {
            // Convert directory name to a PascalCase logical ID, e.g. "hello-world" → "HelloWorld"
            const logicalId = fnDir
                .split('-')
                .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
                .join('');
            // Log retention per environment
            const fnLogRetention = environment === 'prod'
                ? logs.RetentionDays.TEN_YEARS
                : logs.RetentionDays.ONE_WEEK;
            // -----------------------------------------------------------------------
            // 5. NodejsFunction — esbuild bundles TypeScript automatically
            //    projectRoot points to repo root so entry paths under lambda/ are valid.
            // -----------------------------------------------------------------------
            const fn = new aws_lambda_nodejs_1.NodejsFunction(this, `Fn${logicalId}`, {
                functionName: `synthetic-supabase-app-${environment}-${fnDir}`,
                runtime: lambda.Runtime.NODEJS_LATEST,
                timeout: cdk.Duration.seconds(30),
                memorySize: 512,
                role: lambdaRole,
                projectRoot: repoRoot,
                entry: path.join(lambdaBaseDir, fnDir, 'index.ts'),
                handler: 'handler',
                logRetention: fnLogRetention,
                bundling: {
                    minify: true,
                    sourceMap: true,
                    target: 'es2022',
                    // Exclude AWS SDK v3 — available in the Lambda runtime
                    externalModules: ['@aws-sdk/*'],
                },
                environment: {
                    SECRETS_ARN: appSecret.secretArn,
                    ENVIRONMENT: environment,
                    API_GATEWAY_URL: `https://${this.apiGatewayDomain}/api`,
                },
            });
            // -----------------------------------------------------------------------
            // 6. Wire the function to an API Gateway resource
            //    Path: /{fnDir}  (e.g. /hello-world, /process-payment)
            //    Methods: POST + GET
            // -----------------------------------------------------------------------
            const resource = this.api.root.addResource(fnDir);
            const integration = new apigateway.LambdaIntegration(fn, {
                proxy: true,
            });
            resource.addMethod('POST', integration);
            resource.addMethod('GET', integration);
        }
    }
}
exports.LambdaStack = LambdaStack;
//# sourceMappingURL=data:application/json;base64,eyJ2ZXJzaW9uIjozLCJmaWxlIjoibGFtYmRhLXN0YWNrLmpzIiwic291cmNlUm9vdCI6IiIsInNvdXJjZXMiOlsibGFtYmRhLXN0YWNrLnRzIl0sIm5hbWVzIjpbXSwibWFwcGluZ3MiOiI7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7OztBQUFBLGlEQUFtQztBQUNuQywrREFBaUQ7QUFDakQscUVBQStEO0FBQy9ELHVFQUF5RDtBQUN6RCwrRUFBaUU7QUFDakUseURBQTJDO0FBQzNDLDJEQUE2QztBQUU3Qyx1Q0FBeUI7QUFDekIsMkNBQTZCO0FBTTdCLE1BQWEsV0FBWSxTQUFRLEdBQUcsQ0FBQyxLQUFLO0lBQ3hCLEdBQUcsQ0FBcUI7SUFDeEIsZ0JBQWdCLENBQVM7SUFFekMsWUFBWSxLQUFnQixFQUFFLEVBQVUsRUFBRSxLQUF1QjtRQUMvRCxLQUFLLENBQUMsS0FBSyxFQUFFLEVBQUUsRUFBRSxLQUFLLENBQUMsQ0FBQztRQUV4QixNQUFNLEVBQUUsV0FBVyxFQUFFLEdBQUcsS0FBSyxDQUFDO1FBRTlCLDRFQUE0RTtRQUM1RSx5RUFBeUU7UUFDekUsNEVBQTRFO1FBQzVFLE1BQU0sU0FBUyxHQUFHLGNBQWMsQ0FBQyxNQUFNLENBQUMsZ0JBQWdCLENBQ3RELElBQUksRUFDSixZQUFZLEVBQ1osd0JBQXdCLFdBQVcsVUFBVSxDQUM5QyxDQUFDO1FBRUYsNEVBQTRFO1FBQzVFLDJFQUEyRTtRQUMzRSw0RUFBNEU7UUFDNUUsTUFBTSxVQUFVLEdBQUcsSUFBSSxHQUFHLENBQUMsSUFBSSxDQUFDLElBQUksRUFBRSxxQkFBcUIsRUFBRTtZQUMzRCxTQUFTLEVBQUUsSUFBSSxHQUFHLENBQUMsZ0JBQWdCLENBQUMsc0JBQXNCLENBQUM7WUFDM0QsZUFBZSxFQUFFO2dCQUNmLEdBQUcsQ0FBQyxhQUFhLENBQUMsd0JBQXdCLENBQ3hDLDBDQUEwQyxDQUMzQzthQUNGO1NBQ0YsQ0FBQyxDQUFDO1FBRUgsb0NBQW9DO1FBQ3BDLFNBQVMsQ0FBQyxTQUFTLENBQUMsVUFBVSxDQUFDLENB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LFdBQVcsQ0FBQyxDQUFDO1FBQ3pDLENBQUM7SUFDSCxDQUFDO0NBQ0Y7QUFwSUQsa0NBb0lDIiwic291cmNlc0NvbnRlbnQiOlsiaW1wb3J0ICogYXMgY2RrIGZyb20gJ2F3cy1jZGstbGliJztcbmltcG9ydCAqIGFzIGxhbWJkYSBmcm9tICdhd3MtY2RrLWxpYi9hd3MtbGFtYmRhJztcbmltcG9ydCB7IE5vZGVqc0Z1bmN0aW9uIH0gZnJvbSAnYXdzLWNkay1saWIvYXdzLWxhbWJkYS1ub2RlanMnO1xuaW1wb3J0ICogYXMgYXBpZ2F0ZXdheSBmcm9tICdhd3MtY2RrLWxpYi9hd3MtYXBpZ2F0ZXdheSc7XG5pbXBvcnQgKiBhcyBzZWNyZXRzbWFuYWdlciBmcm9tICdhd3MtY2RrLWxpYi9hd3Mtc2VjcmV0c21hbmFnZXInO1xuaW1wb3J0ICogYXMgaWFtIGZyb20gJ2F3cy1jZGstbGliL2F3cy1pYW0nO1xuaW1wb3J0ICogYXMgbG9ncyBmcm9tICdhd3MtY2RrLWxpYi9hd3MtbG9ncyc7XG5pbXBvcnQgeyBDb25zdHJ1Y3QgfSBmcm9tICdjb25zdHJ1Y3RzJztcbmltcG9ydCAqIGFzIGZzIGZyb20gJ2ZzJztcbmltcG9ydCAqIGFzIHBhdGggZnJvbSAncGF0aCc7XG5cbmV4cG9ydCBpbnRlcmZhY2UgTGFtYmRhU3RhY2tQcm9wcyBleHRlbmRzIGNkay5TdGFja1Byb3BzIHtcbiAgZW52aXJvbm1lbnQ6IHN0cmluZztcbn1cblxuZXhwb3J0IGNsYXNzIExhbWJkYVN0YWNrIGV4dGVuZHMgY2RrLlN0YWNrIHtcbiAgcHVibGljIHJlYWRvbmx5IGFwaTogYXBpZ2F0ZXdheS5SZXN0QXBpO1xuICBwdWJsaWMgcmVhZG9ubHkgYXBpR2F0ZXdheURvbWFpbjogc3RyaW5nO1xuXG4gIGNvbnN0cnVjdG9yKHNjb3BlOiBDb25zdHJ1Y3QsIGlkOiBzdHJpbmcsIHByb3BzOiBMYW1iZGFTdGFja1Byb3BzKSB7XG4gICAgc3VwZXIoc2NvcGUsIGlkLCBwcm9wcyk7XG5cbiAgICBjb25zdCB7IGVudmlyb25tZW50IH0gPSBwcm9wcztcblxuICAgIC8vIC0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS1cbiAgICAvLyAxLiBSZWZlcmVuY2UgU2VjcmV0cyBNYW5hZ2VyIHNlY3JldCAoY3JlYXRlZCBleHRlcm5hbGx5IGJlZm9yZSBkZXBsb3kpXG4gICAgLy8gLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLVxuICAgIGNvbnN0IGFwcFNlY3JldCA9IHNlY3JldHNtYW5hZ2VyLlNlY3JldC5mcm9tU2VjcmV0TmFtZVYyKFxuICAgICAgdGhpcyxcbiAgICAgICdBcHBTZWNyZXRzJyxcbiAgICAgIGBTeW50aGV0aWNTdXBhYmFzZUFwcC8ke2Vudmlyb25tZW50fS9zZWNyZXRzYCxcbiAgICApO1xuXG4gICAgLy8gLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLVxuICAgIC8vIDIuIExhbWJkYSBleGVjdXRpb24gcm9sZSB3aXRoIEFXU0xhbWJkYUJhc2ljRXhlY3V0aW9uUm9sZSArIFNlY3JldHMgcmVhZFxuICAgIC8vIC0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS1cbiAgICBjb25zdCBsYW1iZGFSb2xlID0gbmV3IGlhbS5Sb2xlKHRoaXMsICdMYW1iZGFFeGVjdXRpb25Sb2xlJywge1xuICAgICAgYXNzdW1lZEJ5OiBuZXcgaWFtLlNlcnZpY2VQcmluY2lwYWwoJ2xhbWJkYS5hbWF6b25hd3MuY29tJyksXG4gICAgICBtYW5hZ2VkUG9saWNpZXM6IFtcbiAgICAgICAgaWFtLk1hbmFnZWRQb2xpY3kuZnJvbUF3c01hbmFnZWRQb2xpY3lOYW1lKFxuICAgICAgICAgICdzZXJ2aWNlLXJvbGUvQVdTTGFtYmRhQmFzaWNFeGVjdXRpb25Sb2xlJyxcbiAgICAgICAgKSxcbiAgICAgIF0sXG4gICAgfSk7XG5cbiAgICAvLyBBbGxvdyB0aGUgcm9sZSB0byByZWFkIHRoZSBzZWNyZXRcbiAgICBhcHBTZWNyZXQuZ3JhbnRSZWFkKGxhbWJkYVJvbGUpO1xuXG4gICAgLy8gLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLVxuICAgIC8vIDMuIEFQSSBHYXRld2F5IFJlc3RBcGkg4oCUIHN0YWdlIG5hbWUgTVVTVCBiZSBcImFwaVwiXG4gICAgLy8gICAgTm8gQ09SUyBjb25maWcgbmVlZGVkOiBDbG91ZEZyb250IHByb3hpZXMgL2FwaS8qIHRvIGF2b2lkIGNyb3NzLW9yaWdpbiBpc3N1ZXMuXG4gICAgLy8gLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLVxuICAgIGNvbnN0IGxvZ0dyb3VwID0gbmV3IGxvZ3MuTG9nR3JvdXAodGhpcywgJ0FwaUdhdGV3YXlBY2Nlc3NMb2dzJywge1xuICAgICAgcmV0ZW50aW9uOlxuICAgICAgICBlbnZpcm9ubWVudCA9PT0gJ3Byb2QnXG4gICAgICAgICAgPyBsb2dzLlJldGVudGlvbkRheXMuVEVOX1lFQVJTXG4gICAgICAgICAgOiBsb2dzLlJldGVudGlvbkRheXMuT05FX1dFRUssXG4gICAgICByZW1vdmFsUG9saWN5OiBjZGsuUmVtb3ZhbFBvbGljeS5SRVRBSU4sXG4gICAgfSk7XG5cbiAgICB0aGlzLmFwaSA9IG5ldyBhcGlnYXRld2F5LlJlc3RBcGkodGhpcywgJ1Jlc3RBcGknLCB7XG4gICAgICByZXN0QXBpTmFtZTogYHN5bnRoZXRpYy1zdXBhYmFzZS1hcHAtJHtlbnZpcm9ubWVudH1gLFxuICAgICAgZGVzY3JpcHRpb246IGBBUEkgR2F0ZXdheSBmb3Igc3ludGhldGljLXN1cGFiYXNlLWFwcCAoJHtlbnZpcm9ubWVudH0pYCxcbiAgICAgIGRlcGxveU9wdGlvbnM6IHtcbiAgICAgICAgc3RhZ2VOYW1lOiAnYXBpJyxcbiAgICAgICAgYWNjZXNzTG9nRGVzdGluYXRpb246IG5ldyBhcGlnYXRld2F5LkxvZ0dyb3VwTG9nRGVzdGluYXRpb24obG9nR3JvdXApLFxuICAgICAgICBhY2Nlc3NMb2dGb3JtYXQ6IGFwaWdhdGV3YXkuQWNjZXNzTG9nRm9ybWF0Lmpzb25XaXRoU3RhbmRhcmRGaWVsZHMoKSxcbiAgICAgICAgbG9nZ2luZ0xldmVsOiBhcGlnYXRld2F5Lk1ldGhvZExvZ2dpbmdMZXZlbC5JTkZPLFxuICAgICAgICBkYXRhVHJhY2VFbmFibGVkOiBmYWxzZSxcbiAgICAgICAgdGhyb3R0bGluZ1JhdGVMaW1pdDogMTAwLFxuICAgICAgICB0aHJvdHRsaW5nQnVyc3RMaW1pdDogMjAwLFxuICAgICAgfSxcbiAgICAgIC8vIERpc2FibGUgdGhlIGRlZmF1bHQgZXhlY3V0ZS1hcGkgZW5kcG9pbnQgaWYgZGVzaXJlZDsgbGVmdCBlbmFibGVkIGhlcmVcbiAgICAgIC8vIHNvIGN1cmwvUG9zdG1hbiB0ZXN0cyB3b3JrIGJlZm9yZSBDbG91ZEZyb250IGlzIHdpcmVkIHVwLlxuICAgIH0pO1xuXG4gICAgdGhpcy5hcGlHYXRld2F5RG9tYWluID0gYCR7dGhpcy5hcGkucmVzdEFwaUlkfS5leGVjdXRlLWFwaS4ke3RoaXMucmVnaW9ufS5hbWF6b25hd3MuY29tYDtcblxuICAgIC8vIC0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS1cbiAgICAvLyA0LiBBdXRvLWRpc2NvdmVyIExhbWJkYSBmdW5jdGlvbnMgZnJvbSBsYW1iZGEvIGRpcmVjdG9yeVxuICAgIC8vICAgIEVhY2ggc3ViLWRpcmVjdG9yeSBpcyBleHBlY3RlZCB0byBjb250YWluIGFuIGluZGV4LnRzIGhhbmRsZXIuXG4gICAgLy8gLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLVxuICAgIC8vIHByb2plY3RSb290IG11c3QgYmUgc2V0IHRvIHRoZSByZXBvIHJvb3Qgc28gTm9kZWpzRnVuY3Rpb24vZXNidWlsZCBjYW5cbiAgICAvLyByZXNvbHZlIGVudHJ5IGZpbGVzIHRoYXQgbGl2ZSBvdXRzaWRlIHRoZSBpbmZyYS8gcGFja2FnZSBkaXJlY3RvcnkuXG4gICAgY29uc3QgcmVwb1Jvb3QgPSBwYXRoLmpvaW4oX19kaXJuYW1lLCAnLi4nLCAnLi4nLCAnLi4nKTtcbiAgICBjb25zdCBsYW1iZGFCYXNlRGlyID0gcGF0aC5qb2luKHJlcG9Sb290LCAnbGFtYmRhJyk7XG4gICAgY29uc3QgZnVuY3Rpb25EaXJzID0gZnNcbiAgICAgIC5yZWFkZGlyU3luYyhsYW1iZGFCYXNlRGlyLCB7IHdpdGhGaWxlVHlwZXM6IHRydWUgfSlcbiAgICAgIC5maWx0ZXIoKGVudHJ5KSA9PiBlbnRyeS5pc0RpcmVjdG9yeSgpKVxuICAgICAgLm1hcCgoZW50cnkpID0+IGVudHJ5Lm5hbWUpO1xuXG4gICAgZm9yIChjb25zdCBmbkRpciBvZiBmdW5jdGlvbkRpcnMpIHtcbiAgICAgIC8vIENvbnZlcnQgZGlyZWN0b3J5IG5hbWUgdG8gYSBQYXNjYWxDYXNlIGxvZ2ljYWwgSUQsIGUuZy4gXCJoZWxsby13b3JsZFwiIOKGkiBcIkhlbGxvV29ybGRcIlxuICAgICAgY29uc3QgbG9naWNhbElkID0gZm5EaXJcbiAgICAgICAgLnNwbGl0KCctJylcbiAgICAgICAgLm1hcCgocGFydCkgPT4gcGFydC5jaGFyQXQoMCkudG9VcHBlckNhc2UoKSArIHBhcnQuc2xpY2UoMSkpXG4gICAgICAgIC5qb2luKCcnKTtcblxuICAgICAgLy8gTG9nIHJldGVudGlvbiBwZXIgZW52aXJvbm1lbnRcbiAgICAgIGNvbnN0IGZuTG9nUmV0ZW50aW9uID1cbiAgICAgICAgZW52aXJvbm1lbnQgPT09ICdwcm9kJ1xuICAgICAgICAgID8gbG9ncy5SZXRlbnRpb25EYXlzLlRFTl9ZRUFSU1xuICAgICAgICAgIDogbG9ncy5SZXRlbnRpb25EYXlzLk9ORV9XRUVLO1xuXG4gICAgICAvLyAtLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLVxuICAgICAgLy8gNS4gTm9kZWpzRnVuY3Rpb24g4oCUIGVzYnVpbGQgYnVuZGxlcyBUeXBlU2NyaXB0IGF1dG9tYXRpY2FsbHlcbiAgICAgIC8vICAgIHByb2plY3RSb290IHBvaW50cyB0byByZXBvIHJvb3Qgc28gZW50cnkgcGF0aHMgdW5kZXIgbGFtYmRhLyBhcmUgdmFsaWQuXG4gICAgICAvLyAtLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLVxuICAgICAgY29uc3QgZm4gPSBuZXcgTm9kZWpzRnVuY3Rpb24odGhpcywgYEZuJHtsb2dpY2FsSWR9YCwge1xuICAgICAgICBmdW5jdGlvbk5hbWU6IGBzeW50aGV0aWMtc3VwYWJhc2UtYXBwLSR7ZW52aXJvbm1lbnR9LSR7Zm5EaXJ9YCxcbiAgICAgICAgcnVudGltZTogbGFtYmRhLlJ1bnRpbWUuTk9ERUpTX0xBVEVTVCxcbiAgICAgICAgdGltZW91dDogY2RrLkR1cmF0aW9uLnNlY29uZHMoMzApLFxuICAgICAgICBtZW1vcnlTaXplOiA1MTIsXG4gICAgICAgIHJvbGU6IGxhbWJkYVJvbGUsXG4gICAgICAgIHByb2plY3RSb290OiByZXBvUm9vdCxcbiAgICAgICAgZW50cnk6IHBhdGguam9pbihsYW1iZGFCYXNlRGlyLCBmbkRpciwgJ2luZGV4LnRzJyksXG4gICAgICAgIGhhbmRsZXI6ICdoYW5kbGVyJyxcbiAgICAgICAgbG9nUmV0ZW50aW9uOiBmbkxvZ1JldGVudGlvbixcbiAgICAgICAgYnVuZGxpbmc6IHtcbiAgICAgICAgICBtaW5pZnk6IHRydWUsXG4gICAgICAgICAgc291cmNlTWFwOiB0cnVlLFxuICAgICAgICAgIHRhcmdldDogJ2VzMjAyMicsXG4gICAgICAgICAgLy8gRXhjbHVkZSBBV1MgU0RLIHYzIOKAlCBhdmFpbGFibGUgaW4gdGhlIExhbWJkYSBydW50aW1lXG4gICAgICAgICAgZXh0ZXJuYWxNb2R1bGVzOiBbJ0Bhd3Mtc2RrLyonXSxcbiAgICAgICAgfSxcbiAgICAgICAgZW52aXJvbm1lbnQ6IHtcbiAgICAgICAgICBTRUNSRVRTX0FSTjogYXBwU2VjcmV0LnNlY3JldEFybixcbiAgICAgICAgICBFTlZJUk9OTUVOVDogZW52aXJvbm1lbnQsXG4gICAgICAgICAgQVBJX0dBVEVXQVlfVVJMOiBgaHR0cHM6Ly8ke3RoaXMuYXBpR2F0ZXdheURvbWFpbn0vYXBpYCxcbiAgICAgICAgfSxcbiAgICAgIH0pO1xuXG4gICAgICAvLyAtLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLVxuICAgICAgLy8gNi4gV2lyZSB0aGUgZnVuY3Rpb24gdG8gYW4gQVBJIEdhdGV3YXkgcmVzb3VyY2VcbiAgICAgIC8vICAgIFBhdGg6IC97Zm5EaXJ9ICAoZS5nLiAvaGVsbG8td29ybGQsIC9wcm9jZXNzLXBheW1lbnQpXG4gICAgICAvLyAgICBNZXRob2RzOiBQT1NUICsgR0VUXG4gICAgICAvLyAtLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLVxuICAgICAgY29uc3QgcmVzb3VyY2UgPSB0aGlzLmFwaS5yb290LmFkZFJlc291cmNlKGZuRGlyKTtcblxuICAgICAgY29uc3QgaW50ZWdyYXRpb24gPSBuZXcgYXBpZ2F0ZXdheS5MYW1iZGFJbnRlZ3JhdGlvbihmbiwge1xuICAgICAgICBwcm94eTogdHJ1ZSxcbiAgICAgIH0pO1xuXG4gICAgICByZXNvdXJjZS5hZGRNZXRob2QoJ1BPU1QnLCBpbnRlZ3JhdGlvbik7XG4gICAgICByZXNvdXJjZS5hZGRNZXRob2QoJ0dFVCcsIGludGVncmF0aW9uKTtcbiAgICB9XG4gIH1cbn1cbiJdfQ==