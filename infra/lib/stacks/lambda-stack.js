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
        // ---------------------------------------------------------------
        // 1. Reference the secret stored in Secrets Manager
        // ---------------------------------------------------------------
        const appSecret = secretsmanager.Secret.fromSecretNameV2(this, 'AppSecrets', `SyntheticSupabaseApp/${environment}/secrets`);
        // ---------------------------------------------------------------
        // 2. Lambda execution role
        // ---------------------------------------------------------------
        const lambdaRole = new iam.Role(this, 'LambdaExecutionRole', {
            assumedBy: new iam.ServicePrincipal('lambda.amazonaws.com'),
            managedPolicies: [
                iam.ManagedPolicy.fromAwsManagedPolicyName('service-role/AWSLambdaBasicExecutionRole'),
            ],
        });
        // Allow Lambda to read the secret
        appSecret.grantRead(lambdaRole);
        // ---------------------------------------------------------------
        // 3. API Gateway with CloudWatch logging & throttling
        //    Stage name MUST be "api"
        // ---------------------------------------------------------------
        const logGroup = new logs.LogGroup(this, 'ApiGatewayAccessLogs', {
            retention: isProd
                ? logs.RetentionDays.TEN_YEARS
                : logs.RetentionDays.ONE_WEEK,
            removalPolicy: cdk.RemovalPolicy.DESTROY,
        });
        this.api = new apigateway.RestApi(this, 'RestApi', {
            restApiName: `synthetic-supabase-app-${environment}`,
            deployOptions: {
                stageName: 'api',
                accessLogDestination: new apigateway.LogGroupLogDestination(logGroup),
                accessLogFormat: apigateway.AccessLogFormat.jsonWithStandardFields(),
                loggingLevel: apigateway.MethodLoggingLevel.INFO,
                dataTraceEnabled: false,
                throttlingRateLimit: 100,
                throttlingBurstLimit: 200,
            },
            // No CORS config — CloudFront proxies /api/* to avoid cross-origin issues
        });
        this.apiGatewayDomain = `${this.api.restApiId}.execute-api.${this.region}.amazonaws.com`;
        // ---------------------------------------------------------------
        // 4. Auto-discover Lambda functions from the lambda/ directory
        //    __dirname = infra/lib/stacks  →  ../../.. = repo root
        // ---------------------------------------------------------------
        const repoRoot = path.join(__dirname, '..', '..', '..');
        const lambdaBaseDir = path.join(repoRoot, 'lambda');
        const functionDirs = fs
            .readdirSync(lambdaBaseDir, { withFileTypes: true })
            .filter((entry) => entry.isDirectory())
            .map((entry) => entry.name);
        for (const fnDir of functionDirs) {
            const entryFile = path.join(lambdaBaseDir, fnDir, 'index.ts');
            // Skip directories that don't contain an index.ts
            if (!fs.existsSync(entryFile)) {
                continue;
            }
            // Convert kebab-case dir name to PascalCase for CDK logical IDs
            const logicalId = fnDir
                .split('-')
                .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
                .join('');
            // Per-function CloudWatch log group with correct retention
            const fnLogGroup = new logs.LogGroup(this, `${logicalId}LogGroup`, {
                logGroupName: `/aws/lambda/synthetic-supabase-app-${environment}-${fnDir}`,
                retention: isProd
                    ? logs.RetentionDays.TEN_YEARS
                    : logs.RetentionDays.ONE_WEEK,
                removalPolicy: cdk.RemovalPolicy.DESTROY,
            });
            // ---------------------------------------------------------------
            // 5. NodejsFunction — esbuild bundles TypeScript automatically
            //    projectRoot must cover both infra/ and lambda/ directories,
            //    so we set it to the repo root.
            // ---------------------------------------------------------------
            const fn = new aws_lambda_nodejs_1.NodejsFunction(this, `${logicalId}Function`, {
                functionName: `synthetic-supabase-app-${environment}-${fnDir}`,
                entry: entryFile,
                handler: 'handler',
                runtime: lambda.Runtime.NODEJS_LATEST,
                timeout: cdk.Duration.seconds(30),
                memorySize: 512,
                role: lambdaRole,
                logGroup: fnLogGroup,
                projectRoot: repoRoot,
                depsLockFilePath: path.join(lambdaBaseDir, fnDir, 'package.json'),
                environment: {
                    SECRETS_ARN: appSecret.secretArn,
                    ENVIRONMENT: environment,
                    API_GATEWAY_URL: `https://${this.apiGatewayDomain}/api`,
                },
                bundling: {
                    minify: false,
                    sourceMap: true,
                    target: 'es2022',
                    // Exclude AWS SDK v3 — available in the Lambda runtime
                    externalModules: ['@aws-sdk/*'],
                },
            });
            // ---------------------------------------------------------------
            // 6. API Gateway resource + methods for each function
            //    Route: /fnDir  (e.g. /hello-world, /process-payment)
            // ---------------------------------------------------------------
            const resource = this.api.root.addResource(fnDir);
            // Support both GET and POST on each route
            resource.addMethod('GET', new apigateway.LambdaIntegration(fn, { proxy: true }));
            resource.addMethod('POST', new apigateway.LambdaIntegration(fn, { proxy: true }));
        }
    }
}
exports.LambdaStack = LambdaStack;
//# sourceMappingURL=data:application/json;base64,eyJ2ZXJzaW9uIjozLCJmaWxlIjoibGFtYmRhLXN0YWNrLmpzIiwic291cmNlUm9vdCI6IiIsInNvdXJjZXMiOlsibGFtYmRhLXN0YWNrLnRzIl0sIm5hbWVzIjpbXSwibWFwcGluZ3MiOiI7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7OztBQUFBLGlEQUFtQztBQUNuQywrREFBaUQ7QUFDakQscUVBQStEO0FBQy9ELHVFQUF5RDtBQUN6RCwrRUFBaUU7QUFDakUseURBQTJDO0FBQzNDLDJEQUE2QztBQUU3Qyx1Q0FBeUI7QUFDekIsMkNBQTZCO0FBTTdCLE1BQWEsV0FBWSxTQUFRLEdBQUcsQ0FBQyxLQUFLO0lBQ3hCLEdBQUcsQ0FBcUI7SUFDeEIsZ0JBQWdCLENBQVM7SUFFekMsWUFBWSxLQUFnQixFQUFFLEVBQVUsRUFBRSxLQUF1QjtRQUMvRCxLQUFLLENBQUMsS0FBSyxFQUFFLEVBQUUsRUFBRSxLQUFLLENBQUMsQ0FBQztRQUV4QixNQUFNLEVBQUUsV0FBVyxFQUFFLEdBQUcsS0FBSyxDQUFDO1FBQzlCLE1BQU0sTUFBTSxHQUFHLFdBQVcsS0FBSyxNQUFNLENBQUM7UUFFdEMsa0VBQWtFO1FBQ2xFLG9EQUFvRDtRQUNwRCxrRUFBa0U7UUFDbEUsTUFBTSxTQUFTLEdBQUcsY0FBYyxDQUFDLE1BQU0sQ0FBQyxnQkFBZ0IsQ0FDdEQsSUFBSSxFQUNKLFlBQVksRUFDWix3QkFBd0IsV0FBVyxVQUFVLENBQzlDLENBQUM7UUFFRixrRUFBa0U7UUFDbEUsMkJBQTJCO1FBQzNCLGtFQUFrRTtRQUNsRSxNQUFNLFVBQVUsR0FBRyxJQUFJLEdBQUcsQ0FBQyxJQUFJLENBQUMsSUFBSSxFQUFFLHFCQUFxQixFQUFFO1lBQzNELFNBQVMsRUFBRSxJQUFJLEdBQUcsQ0FBQyxnQkFBZ0IsQ0FBQyxzQkFBc0IsQ0FBQztZQUMzRCxlQUFlLEVBQUU7Z0JBQ2YsR0FBRyxDQUFDLGFBQWEsQ0FBQyx3QkFBd0IsQ0FDeEMsMENBQTBDLENBQzNDO2FBQ0Y7U0FDRixDQUFDLENBQUM7UUFFSCxrQ0FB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RUgsa0VBQWtFO1lBQ2xFLHNEQUFzRDtZQUN0RCwwREFBMEQ7WUFDMUQsa0VBQWtFO1lBQ2xFLE1BQU0sUUFBUSxHQUFHLElBQUksQ0FBQyxHQUFHLENBQUMsSUFBSSxDQUFDLFdBQVcsQ0FBQyxLQUFLLENBQUMsQ0FBQztZQUVsRCwwQ0FBMEM7WUFDMUMsUUFBUSxDQUFDLFNBQVMsQ0FDaEIsS0FBSyxFQUNMLElBQUksVUFBVSxDQUFDLGlCQUFpQixDQUFDLEVBQUUsRUFBRSxFQUFFLEtBQUssRUFBRSxJQUFJLEVBQUUsQ0FBQyxDQUN0RCxDQUFDO1lBQ0YsUUFBUSxDQUFDLFNBQVMsQ0FDaEIsTUFBTSxFQUNOLElBQUksVUFBVSxDQUFDLGlCQUFpQixDQUFDLEVBQUUsRUFBRSxFQUFFLEtBQUssRUFBRSxJQUFJLEVBQUUsQ0FBQyxDQUN0RCxDQUFDO1FBQ0osQ0FBQztJQUNILENBQUM7Q0FDRjtBQW5KRCxrQ0FtSkMiLCJzb3VyY2VzQ29udGVudCI6WyJpbXBvcnQgKiBhcyBjZGsgZnJvbSAnYXdzLWNkay1saWInO1xuaW1wb3J0ICogYXMgbGFtYmRhIGZyb20gJ2F3cy1jZGstbGliL2F3cy1sYW1iZGEnO1xuaW1wb3J0IHsgTm9kZWpzRnVuY3Rpb24gfSBmcm9tICdhd3MtY2RrLWxpYi9hd3MtbGFtYmRhLW5vZGVqcyc7XG5pbXBvcnQgKiBhcyBhcGlnYXRld2F5IGZyb20gJ2F3cy1jZGstbGliL2F3cy1hcGlnYXRld2F5JztcbmltcG9ydCAqIGFzIHNlY3JldHNtYW5hZ2VyIGZyb20gJ2F3cy1jZGstbGliL2F3cy1zZWNyZXRzbWFuYWdlcic7XG5pbXBvcnQgKiBhcyBpYW0gZnJvbSAnYXdzLWNkay1saWIvYXdzLWlhbSc7XG5pbXBvcnQgKiBhcyBsb2dzIGZyb20gJ2F3cy1jZGstbGliL2F3cy1sb2dzJztcbmltcG9ydCB7IENvbnN0cnVjdCB9IGZyb20gJ2NvbnN0cnVjdHMnO1xuaW1wb3J0ICogYXMgZnMgZnJvbSAnZnMnO1xuaW1wb3J0ICogYXMgcGF0aCBmcm9tICdwYXRoJztcblxuZXhwb3J0IGludGVyZmFjZSBMYW1iZGFTdGFja1Byb3BzIGV4dGVuZHMgY2RrLlN0YWNrUHJvcHMge1xuICBlbnZpcm9ubWVudDogc3RyaW5nO1xufVxuXG5leHBvcnQgY2xhc3MgTGFtYmRhU3RhY2sgZXh0ZW5kcyBjZGsuU3RhY2sge1xuICBwdWJsaWMgcmVhZG9ubHkgYXBpOiBhcGlnYXRld2F5LlJlc3RBcGk7XG4gIHB1YmxpYyByZWFkb25seSBhcGlHYXRld2F5RG9tYWluOiBzdHJpbmc7XG5cbiAgY29uc3RydWN0b3Ioc2NvcGU6IENvbnN0cnVjdCwgaWQ6IHN0cmluZywgcHJvcHM6IExhbWJkYVN0YWNrUHJvcHMpIHtcbiAgICBzdXBlcihzY29wZSwgaWQsIHByb3BzKTtcblxuICAgIGNvbnN0IHsgZW52aXJvbm1lbnQgfSA9IHByb3BzO1xuICAgIGNvbnN0IGlzUHJvZCA9IGVudmlyb25tZW50ID09PSAncHJvZCc7XG5cbiAgICAvLyAtLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS1cbiAgICAvLyAxLiBSZWZlcmVuY2UgdGhlIHNlY3JldCBzdG9yZWQgaW4gU2VjcmV0cyBNYW5hZ2VyXG4gICAgLy8gLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tXG4gICAgY29uc3QgYXBwU2VjcmV0ID0gc2VjcmV0c21hbmFnZXIuU2VjcmV0LmZyb21TZWNyZXROYW1lVjIoXG4gICAgICB0aGlzLFxuICAgICAgJ0FwcFNlY3JldHMnLFxuICAgICAgYFN5bnRoZXRpY1N1cGFiYXNlQXBwLyR7ZW52aXJvbm1lbnR9L3NlY3JldHNgLFxuICAgICk7XG5cbiAgICAvLyAtLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS1cbiAgICAvLyAyLiBMYW1iZGEgZXhlY3V0aW9uIHJvbGVcbiAgICAvLyAtLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS1cbiAgICBjb25zdCBsYW1iZGFSb2xlID0gbmV3IGlhbS5Sb2xlKHRoaXMsICdMYW1iZGFFeGVjdXRpb25Sb2xlJywge1xuICAgICAgYXNzdW1lZEJ5OiBuZXcgaWFtLlNlcnZpY2VQcmluY2lwYWwoJ2xhbWJkYS5hbWF6b25hd3MuY29tJyksXG4gICAgICBtYW5hZ2VkUG9saWNpZXM6IFtcbiAgICAgICAgaWFtLk1hbmFnZWRQb2xpY3kuZnJvbUF3c01hbmFnZWRQb2xpY3lOYW1lKFxuICAgICAgICAgICdzZXJ2aWNlLXJvbGUvQVdTTGFtYmRhQmFzaWNFeGVjdXRpb25Sb2xlJyxcbiAgICAgICAgKSxcbiAgICAgIF0sXG4gICAgfSk7XG5cbiAgICAvLyBBbGxvdyBMYW1iZGEgdG8gcmVhZCB0aGUgc2VjcmV0XG4gICAgYXBwU2VjcmV0LmdyYW50UmVhZChsYW1iZGFSb2xlKTtcblxuICAgIC8vIC0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLVxuICAgIC8vIDMuIEFQSSBHYXRld2F5IHdpdGggQ2xvdWRXYXRjaCBsb2dnaW5nICYgdGhyb3R0bGluZ1xuICAgIC8vICAgIFN0YWdlIG5hbWUgTVVTVCBiZSBcImFwaVwiXG4gICAgLy8gLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tXG4gICAgY29uc3QgbG9nR3JvdXAgPSBuZXcgbG9ncy5Mb2dHcm91cCh0aGlzLCAnQXBpR2F0ZXdheUFjY2Vzc0xvZ3MnLCB7XG4gICAgICByZXRlbnRpb246IGlzUHJvZFxuICAgICAgICA/IGxvZ3MuUmV0ZW50aW9uRGF5cy5URU5fWUVBUlNcbiAgICAgICAgOiBsb2dzLlJldGVudGlvbkRheXMuT05FX1dFRUssXG4gICAgICByZW1vdmFsUG9saWN5OiBjZGsuUmVtb3ZhbFBvbGljeS5ERVNUUk9ZLFxuICAgIH0pO1xuXG4gICAgdGhpcy5hcGkgPSBuZXcgYXBpZ2F0ZXdheS5SZXN0QXBpKHRoaXMsICdSZXN0QXBpJywge1xuICAgICAgcmVzdEFwaU5hbWU6IGBzeW50aGV0aWMtc3VwYWJhc2UtYXBwLSR7ZW52aXJvbm1lbnR9YCxcbiAgICAgIGRlcGxveU9wdGlvbnM6IHtcbiAgICAgICAgc3RhZ2VOYW1lOiAnYXBpJyxcbiAgICAgICAgYWNjZXNzTG9nRGVzdGluYXRpb246IG5ldyBhcGlnYXRld2F5LkxvZ0dyb3VwTG9nRGVzdGluYXRpb24obG9nR3JvdXApLFxuICAgICAgICBhY2Nlc3NMb2dGb3JtYXQ6IGFwaWdhdGV3YXkuQWNjZXNzTG9nRm9ybWF0Lmpzb25XaXRoU3RhbmRhcmRGaWVsZHMoKSxcbiAgICAgICAgbG9nZ2luZ0xldmVsOiBhcGlnYXRld2F5Lk1ldGhvZExvZ2dpbmdMZXZlbC5JTkZPLFxuICAgICAgICBkYXRhVHJhY2VFbmFibGVkOiBmYWxzZSxcbiAgICAgICAgdGhyb3R0bGluZ1JhdGVMaW1pdDogMTAwLFxuICAgICAgICB0aHJvdHRsaW5nQnVyc3RMaW1pdDogMjAwLFxuICAgICAgfSxcbiAgICAgIC8vIE5vIENPUlMgY29uZmlnIOKAlCBDbG91ZEZyb250IHByb3hpZXMgL2FwaS8qIHRvIGF2b2lkIGNyb3NzLW9yaWdpbiBpc3N1ZXNcbiAgICB9KTtcblxuICAgIHRoaXMuYXBpR2F0ZXdheURvbWFpbiA9IGAke3RoaXMuYXBpLnJlc3RBcGlJZH0uZXhlY3V0ZS1hcGkuJHt0aGlzLnJlZ2lvbn0uYW1hem9uYXdzLmNvbWA7XG5cbiAgICAvLyAtLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS1cbiAgICAvLyA0LiBBdXRvLWRpc2NvdmVyIExhbWJkYSBmdW5jdGlvbnMgZnJvbSB0aGUgbGFtYmRhLyBkaXJlY3RvcnlcbiAgICAvLyAgICBfX2Rpcm5hbWUgPSBpbmZyYS9saWIvc3RhY2tzICDihpIgIC4uLy4uLy4uID0gcmVwbyByb290XG4gICAgLy8gLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tXG4gICAgY29uc3QgcmVwb1Jvb3QgPSBwYXRoLmpvaW4oX19kaXJuYW1lLCAnLi4nLCAnLi4nLCAnLi4nKTtcbiAgICBjb25zdCBsYW1iZGFCYXNlRGlyID0gcGF0aC5qb2luKHJlcG9Sb290LCAnbGFtYmRhJyk7XG5cbiAgICBjb25zdCBmdW5jdGlvbkRpcnMgPSBmc1xuICAgICAgLnJlYWRkaXJTeW5jKGxhbWJkYUJhc2VEaXIsIHsgd2l0aEZpbGVUeXBlczogdHJ1ZSB9KVxuICAgICAgLmZpbHRlcigoZW50cnkpID0+IGVudHJ5LmlzRGlyZWN0b3J5KCkpXG4gICAgICAubWFwKChlbnRyeSkgPT4gZW50cnkubmFtZSk7XG5cbiAgICBmb3IgKGNvbnN0IGZuRGlyIG9mIGZ1bmN0aW9uRGlycykge1xuICAgICAgY29uc3QgZW50cnlGaWxlID0gcGF0aC5qb2luKGxhbWJkYUJhc2VEaXIsIGZuRGlyLCAnaW5kZXgudHMnKTtcblxuICAgICAgLy8gU2tpcCBkaXJlY3RvcmllcyB0aGF0IGRvbid0IGNvbnRhaW4gYW4gaW5kZXgudHNcbiAgICAgIGlmICghZnMuZXhpc3RzU3luYyhlbnRyeUZpbGUpKSB7XG4gICAgICAgIGNvbnRpbnVlO1xuICAgICAgfVxuXG4gICAgICAvLyBDb252ZXJ0IGtlYmFiLWNhc2UgZGlyIG5hbWUgdG8gUGFzY2FsQ2FzZSBmb3IgQ0RLIGxvZ2ljYWwgSURzXG4gICAgICBjb25zdCBsb2dpY2FsSWQgPSBmbkRpclxuICAgICAgICAuc3BsaXQoJy0nKVxuICAgICAgICAubWFwKChwYXJ0KSA9PiBwYXJ0LmNoYXJBdCgwKS50b1VwcGVyQ2FzZSgpICsgcGFydC5zbGljZSgxKSlcbiAgICAgICAgLmpvaW4oJycpO1xuXG4gICAgICAvLyBQZXItZnVuY3Rpb24gQ2xvdWRXYXRjaCBsb2cgZ3JvdXAgd2l0aCBjb3JyZWN0IHJldGVudGlvblxuICAgICAgY29uc3QgZm5Mb2dHcm91cCA9IG5ldyBsb2dzLkxvZ0dyb3VwKFxuICAgICAgICB0aGlzLFxuICAgICAgICBgJHtsb2dpY2FsSWR9TG9nR3JvdXBgLFxuICAgICAgICB7XG4gICAgICAgICAgbG9nR3JvdXBOYW1lOiBgL2F3cy9sYW1iZGEvc3ludGhldGljLXN1cGFiYXNlLWFwcC0ke2Vudmlyb25tZW50fS0ke2ZuRGlyfWAsXG4gICAgICAgICAgcmV0ZW50aW9uOiBpc1Byb2RcbiAgICAgICAgICAgID8gbG9ncy5SZXRlbnRpb25EYXlzLlRFTl9ZRUFSU1xuICAgICAgICAgICAgOiBsb2dzLlJldGVudGlvbkRheXMuT05FX1dFRUssXG4gICAgICAgICAgcmVtb3ZhbFBvbGljeTogY2RrLlJlbW92YWxQb2xpY3kuREVTVFJPWSxcbiAgICAgICAgfSxcbiAgICAgICk7XG5cbiAgICAgIC8vIC0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLVxuICAgICAgLy8gNS4gTm9kZWpzRnVuY3Rpb24g4oCUIGVzYnVpbGQgYnVuZGxlcyBUeXBlU2NyaXB0IGF1dG9tYXRpY2FsbHlcbiAgICAgIC8vICAgIHByb2plY3RSb290IG11c3QgY292ZXIgYm90aCBpbmZyYS8gYW5kIGxhbWJkYS8gZGlyZWN0b3JpZXMsXG4gICAgICAvLyAgICBzbyB3ZSBzZXQgaXQgdG8gdGhlIHJlcG8gcm9vdC5cbiAgICAgIC8vIC0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLVxuICAgICAgY29uc3QgZm4gPSBuZXcgTm9kZWpzRnVuY3Rpb24odGhpcywgYCR7bG9naWNhbElkfUZ1bmN0aW9uYCwge1xuICAgICAgICBmdW5jdGlvbk5hbWU6IGBzeW50aGV0aWMtc3VwYWJhc2UtYXBwLSR7ZW52aXJvbm1lbnR9LSR7Zm5EaXJ9YCxcbiAgICAgICAgZW50cnk6IGVudHJ5RmlsZSxcbiAgICAgICAgaGFuZGxlcjogJ2hhbmRsZXInLFxuICAgICAgICBydW50aW1lOiBsYW1iZGEuUnVudGltZS5OT0RFSlNfTEFURVNULFxuICAgICAgICB0aW1lb3V0OiBjZGsuRHVyYXRpb24uc2Vjb25kcygzMCksXG4gICAgICAgIG1lbW9yeVNpemU6IDUxMixcbiAgICAgICAgcm9sZTogbGFtYmRhUm9sZSxcbiAgICAgICAgbG9nR3JvdXA6IGZuTG9nR3JvdXAsXG4gICAgICAgIHByb2plY3RSb290OiByZXBvUm9vdCxcbiAgICAgICAgZGVwc0xvY2tGaWxlUGF0aDogcGF0aC5qb2luKGxhbWJkYUJhc2VEaXIsIGZuRGlyLCAncGFja2FnZS5qc29uJyksXG4gICAgICAgIGVudmlyb25tZW50OiB7XG4gICAgICAgICAgU0VDUkVUU19BUk46IGFwcFNlY3JldC5zZWNyZXRBcm4sXG4gICAgICAgICAgRU5WSVJPTk1FTlQ6IGVudmlyb25tZW50LFxuICAgICAgICAgIEFQSV9HQVRFV0FZX1VSTDogYGh0dHBzOi8vJHt0aGlzLmFwaUdhdGV3YXlEb21haW59L2FwaWAsXG4gICAgICAgIH0sXG4gICAgICAgIGJ1bmRsaW5nOiB7XG4gICAgICAgICAgbWluaWZ5OiBmYWxzZSxcbiAgICAgICAgICBzb3VyY2VNYXA6IHRydWUsXG4gICAgICAgICAgdGFyZ2V0OiAnZXMyMDIyJyxcbiAgICAgICAgICAvLyBFeGNsdWRlIEFXUyBTREsgdjMg4oCUIGF2YWlsYWJsZSBpbiB0aGUgTGFtYmRhIHJ1bnRpbWVcbiAgICAgICAgICBleHRlcm5hbE1vZHVsZXM6IFsnQGF3cy1zZGsvKiddLFxuICAgICAgICB9LFxuICAgICAgfSk7XG5cbiAgICAgIC8vIC0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLVxuICAgICAgLy8gNi4gQVBJIEdhdGV3YXkgcmVzb3VyY2UgKyBtZXRob2RzIGZvciBlYWNoIGZ1bmN0aW9uXG4gICAgICAvLyAgICBSb3V0ZTogL2ZuRGlyICAoZS5nLiAvaGVsbG8td29ybGQsIC9wcm9jZXNzLXBheW1lbnQpXG4gICAgICAvLyAtLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS1cbiAgICAgIGNvbnN0IHJlc291cmNlID0gdGhpcy5hcGkucm9vdC5hZGRSZXNvdXJjZShmbkRpcik7XG5cbiAgICAgIC8vIFN1cHBvcnQgYm90aCBHRVQgYW5kIFBPU1Qgb24gZWFjaCByb3V0ZVxuICAgICAgcmVzb3VyY2UuYWRkTWV0aG9kKFxuICAgICAgICAnR0VUJyxcbiAgICAgICAgbmV3IGFwaWdhdGV3YXkuTGFtYmRhSW50ZWdyYXRpb24oZm4sIHsgcHJveHk6IHRydWUgfSksXG4gICAgICApO1xuICAgICAgcmVzb3VyY2UuYWRkTWV0aG9kKFxuICAgICAgICAnUE9TVCcsXG4gICAgICAgIG5ldyBhcGlnYXRld2F5LkxhbWJkYUludGVncmF0aW9uKGZuLCB7IHByb3h5OiB0cnVlIH0pLFxuICAgICAgKTtcbiAgICB9XG4gIH1cbn1cbiJdfQ==