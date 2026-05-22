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
        // 1. Reference secrets stored in Secrets Manager
        // -------------------------------------------------------------------------
        const appSecrets = secretsmanager.Secret.fromSecretNameV2(this, 'AppSecrets', `SyntheticSupabaseApp/${environment}/secrets`);
        // -------------------------------------------------------------------------
        // 2. Lambda execution role with basic execution + Secrets Manager read
        // -------------------------------------------------------------------------
        const lambdaRole = new iam.Role(this, 'LambdaExecutionRole', {
            assumedBy: new iam.ServicePrincipal('lambda.amazonaws.com'),
            managedPolicies: [
                iam.ManagedPolicy.fromAwsManagedPolicyName('service-role/AWSLambdaBasicExecutionRole'),
            ],
        });
        // Allow the role to read the secret
        appSecrets.grantRead(lambdaRole);
        // -------------------------------------------------------------------------
        // 3. API Gateway RestApi with stage "api", CloudWatch logging, throttling
        // -------------------------------------------------------------------------
        const logRetention = environment === 'prod'
            ? logs.RetentionDays.TEN_YEARS
            : logs.RetentionDays.ONE_WEEK;
        const apiLogGroup = new logs.LogGroup(this, 'ApiGatewayAccessLogs', {
            retention: logRetention,
            removalPolicy: environment === 'prod'
                ? cdk.RemovalPolicy.RETAIN
                : cdk.RemovalPolicy.DESTROY,
        });
        const api = new apigateway.RestApi(this, 'RestApi', {
            restApiName: `synthetic-supabase-app-${environment}`,
            deployOptions: {
                stageName: 'api',
                accessLogDestination: new apigateway.LogGroupLogDestination(apiLogGroup),
                accessLogFormat: apigateway.AccessLogFormat.jsonWithStandardFields(),
                loggingLevel: apigateway.MethodLoggingLevel.INFO,
                dataTraceEnabled: false,
                throttlingRateLimit: 100,
                throttlingBurstLimit: 200,
            },
            // No CORS config — CloudFront proxies /api/* to avoid cross-origin issues
        });
        this.api = api;
        this.apiGatewayDomain = `${api.restApiId}.execute-api.${this.region}.amazonaws.com`;
        // -------------------------------------------------------------------------
        // 4. Auto-discover Lambda functions from the lambda/ directory
        // -------------------------------------------------------------------------
        // __dirname at runtime = infra/lib/stacks (compiled JS location)
        // Repo root is three levels up: infra/lib/stacks -> infra/lib -> infra -> repo root
        const repoRoot = path.resolve(__dirname, '..', '..', '..');
        const lambdaDir = path.join(repoRoot, 'lambda');
        const functionDirs = fs
            .readdirSync(lambdaDir, { withFileTypes: true })
            .filter((entry) => entry.isDirectory())
            .map((entry) => entry.name);
        for (const fnDir of functionDirs) {
            // Convert kebab-case directory name to PascalCase construct id
            const constructId = fnDir
                .split('-')
                .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
                .join('');
            const entryFile = path.join(lambdaDir, fnDir, 'index.ts');
            // -----------------------------------------------------------------------
            // 5. Create a dedicated CloudWatch log group per function
            // -----------------------------------------------------------------------
            const lambdaLogGroup = new logs.LogGroup(this, `${constructId}LogGroup`, {
                logGroupName: `/aws/lambda/synthetic-supabase-app-${environment}-${fnDir}`,
                retention: logRetention,
                removalPolicy: environment === 'prod'
                    ? cdk.RemovalPolicy.RETAIN
                    : cdk.RemovalPolicy.DESTROY,
            });
            // -----------------------------------------------------------------------
            // 6. Create NodejsFunction (esbuild bundling, TypeScript)
            //    - projectRoot = repo root (esbuild lives in repo root node_modules)
            //    - depsLockFilePath = repo root package-lock.json
            //    - entry must be under projectRoot (it is: lambda/ is inside repo root)
            // -----------------------------------------------------------------------
            const fn = new aws_lambda_nodejs_1.NodejsFunction(this, `${constructId}Function`, {
                functionName: `synthetic-supabase-app-${environment}-${fnDir}`,
                entry: entryFile,
                handler: 'handler',
                runtime: lambda.Runtime.NODEJS_LATEST,
                timeout: cdk.Duration.seconds(30),
                memorySize: 512,
                role: lambdaRole,
                logGroup: lambdaLogGroup,
                projectRoot: repoRoot,
                depsLockFilePath: path.join(repoRoot, 'package-lock.json'),
                environment: {
                    SECRETS_ARN: appSecrets.secretArn,
                    ENVIRONMENT: environment,
                    API_GATEWAY_URL: `https://${this.apiGatewayDomain}/api`,
                },
                bundling: {
                    minify: false,
                    sourceMap: true,
                    target: 'node18',
                    externalModules: [
                        // aws-sdk v3 is provided by the Lambda runtime
                        '@aws-sdk/*',
                    ],
                },
            });
            // -----------------------------------------------------------------------
            // 7. Wire each function to API Gateway: /<fn-dir-name> with GET + POST
            // -----------------------------------------------------------------------
            const resource = api.root.addResource(fnDir);
            resource.addMethod('GET', new apigateway.LambdaIntegration(fn, { proxy: true }));
            resource.addMethod('POST', new apigateway.LambdaIntegration(fn, { proxy: true }));
        }
    }
}
exports.LambdaStack = LambdaStack;
//# sourceMappingURL=data:application/json;base64,eyJ2ZXJzaW9uIjozLCJmaWxlIjoibGFtYmRhLXN0YWNrLmpzIiwic291cmNlUm9vdCI6IiIsInNvdXJjZXMiOlsibGFtYmRhLXN0YWNrLnRzIl0sIm5hbWVzIjpbXSwibWFwcGluZ3MiOiI7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7OztBQUFBLGlEQUFtQztBQUNuQywrREFBaUQ7QUFDakQscUVBQStEO0FBQy9ELHVFQUF5RDtBQUN6RCwrRUFBaUU7QUFDakUseURBQTJDO0FBQzNDLDJEQUE2QztBQUU3Qyx1Q0FBeUI7QUFDekIsMkNBQTZCO0FBTTdCLE1BQWEsV0FBWSxTQUFRLEdBQUcsQ0FBQyxLQUFLO0lBQ3hCLEdBQUcsQ0FBcUI7SUFDeEIsZ0JBQWdCLENBQVM7SUFFekMsWUFBWSxLQUFnQixFQUFFLEVBQVUsRUFBRSxLQUF1QjtRQUMvRCxLQUFLLENBQUMsS0FBSyxFQUFFLEVBQUUsRUFBRSxLQUFLLENBQUMsQ0FBQztRQUV4QixNQUFNLEVBQUUsV0FBVyxFQUFFLEdBQUcsS0FBSyxDQUFDO1FBRTlCLDRFQUE0RTtRQUM1RSxpREFBaUQ7UUFDakQsNEVBQTRFO1FBQzVFLE1BQU0sVUFBVSxHQUFHLGNBQWMsQ0FBQyxNQUFNLENBQUMsZ0JBQWdCLENBQ3ZELElBQUksRUFDSixZQUFZLEVBQ1osd0JBQXdCLFdBQVcsVUFBVSxDQUM5QyxDQUFDO1FBRUYsNEVBQTRFO1FBQzVFLHVFQUF1RTtRQUN2RSw0RUFBNEU7UUFDNUUsTUFBTSxVQUFVLEdBQUcsSUFBSSxHQUFHLENBQUMsSUFBSSxDQUFDLElBQUksRUFBRSxxQkFBcUIsRUFBRTtZQUMzRCxTQUFTLEVBQUUsSUFBSSxHQUFHLENBQUMsZ0JBQWdCLENBQUMsc0JBQXNCLENBQUM7WUFDM0QsZUFBZSxFQUFFO2dCQUNmLEdBQUcsQ0FBQyxhQUFhLENBQUMsd0JBQXdCLENBQ3hDLDBDQUEwQyxDQUMzQzthQUNGO1NBQ0YsQ0FBQyxDQUFDO1FBRUgsb0NBQW9DO1FBQ3BDLFVBQVUsQ0FBQyxTQUFTLENBQUMsVUFBVSxDQUFDLENBQUM7UUFFakMsNEVBQTRFO1FBQzVFLDBFQUEwRTtRQUMxRSw0RUFBNEU7UUFDNUUsTUFBTSxZQUFZLEdBQ2hCLFdBQVcsS0FBSyxNQUFNO1lBQ3BCLENBQUMsQ0FBQyxJQUFJLENBQUMsYUFBYSxDQUFDLFNBQVM7WUFDOUIsQ0FBQyxDQUFDLElBQUksQ0FBQyxhQUFhLENBQUMsUUFBUSxDQUFDO1FBRWxDLE1BQU0sV0FBVyxHQUFHLElBQUksSUFBSSxDQUFDLFFBQVEsQ0FBQyxJQUFJLEVBQUUsc0JBQXNCLEVBQUU7WUFDbEUsU0FBUyxFQUFFLFlBQVk7WUFDdkIsYUFBYSxFQUNYLFdBQVcsS0FBSyxNQUFNO2dCQUNwQixDQUFDLENBQUMsR0FBRyxDQUFDLGFBQWEsQ0FBQyxNQUFNO2dCQUMxQixDQUFDLENBQUMsR0FBRyxDQUFDLGFBQWEsQ0FBQyxPQUFPO1NBQ2hDLENBQUMsQ0FBQztRQUVILE1BQU0sR0FBRyxHQUFHLElBQUksVUFBVSxDQUFDLE9BQU8sQ0FBQyxJQUFJLEVBQUUsU0FBUyxFQUFFO1lBQ2xELFdBQVcsRUFBRSwwQkFBMEIsV0FBVyxFQUFFO1lBQ3BELGFBQWEsRUFBRTtnQkFDYixTQUFTLEVBQUUsS0FBSztnQkFDaEIsb0JBQW9CLEVBQUUsSUFBSSxVQUFVLENBQUMsc0JBQXNCLENBQUMsV0FBVyxDQUFDO2dCQUN4RSxlQUFlLEVBQUUsVUFBVSxDQUFDLGVBQWUsQ0FBQyxzQkFBc0IsRUFBRTtnQkFDcEUsWUFBWSxFQUFFLFVBQVUsQ0FBQyxrQkFBa0IsQ0FBQyxJQUFJO2dCQUNoRCxnQkFBZ0IsRUFBRSxLQUFLO2dCQUN2QixtQkFBbUIsRUFBRSxHQUFHO2dCQUN4QixvQkFBb0IsRUFBRSxHQUFHO2FBQzFCO1lBQ0QsMEVBQTBFO1NBQzNFLENBQUMsQ0FBQztRQUVILElBQUksQ0FBQyxHQUFHLEdBQUcsR0FBRyxDQUFDO1FBQ2YsSUFBSSxDQUFDLGdCQUFnQixHQUFHLEdBQUcsR0FBRyxDQUFDLFNBQVMsZ0JBQWdCLElBQUksQ0FBQyxNQUFNLGdCQUFnQixDQUFDO1FBRXBGLDRFQUE0RTtRQUM1RSwrREFBK0Q7UUFDL0QsNEVBQTRFO1FBQzVFLGlFQUFpRTtRQUNqRSxvRkFBb0Y7UUFDcEYsTUFBTSxRQUFRLEdBQUcsSUFBSSxDQUFDLE9BQU8sQ0FBQyxTQUFTLEVBQUUsSUFBSSxFQUFFLElBQUksRUFBRSxJQUFJLENBQUMsQ0FBQztRQUMzRCxNQUFNLFNBQVMsR0FBRyxJQUFJLENBQUMsSUFBSSxDQUFDLFFBQVEsRUFBRSxRQUFRLENBQUMsQ0FBQztRQUVoRCxNQUFNLFlBQVksR0FBRyxFQUFFO2FBQ3BCLFdBQVcsQ0FBQyxTQUFTLEVBQUUsRUFBRSxhQUFhLEVBQUUsSUFBSSxFQUFFLENBQUM7YUFDL0MsTUFBTSxDQUFDLENBQUMsS0FBSyxFQUFFLEVBQUUsQ0FBQyxLQUFLLENBQUMsV0FBVyxFQUFFLENBQUM7YUFDdEMsR0FBRyxDQUFDLENBQUMsS0FBSyxFQUFFLEVBQUUsQ0FBQyxLQUFLLENBQUMsSUFBSSxDQUFDLENBQUM7UUFFOUIsS0FBSyxNQUFNLEtBQUssSUFBSSxZQUFZLEVBQUUsQ0FBQztZQUNqQywrREFBK0Q7WUFDL0QsTUFBTSxXQUFXLEdBQUcsS0FBSztpQkFDdEIsS0FBSyxDQUFDLEdBQUcsQ0FBQztpQkFDVixHQUFHLENBQUMsQ0FBQyxJQUFJLEVBQUUsRUFBRSxDQUFDLElBQUksQ0FBQyxNQUFNLENBQUMsQ0FBQyxDQUFDLENBQUMsV0FBVyxFQUFFLEdBQUcsSUFBSSxDQUFDLEtBQUssQ0FBQyxDQUFDLENBQUMsQ0FBQztpQkFDM0QsSUFBSSxDQUFDLEVBQUUsQ0FBQyxDQUFDO1lBRVosTUFBTSxTQUFTLEdBQUcsSUFBSSxDQUFDLElBQUksQ0FBQyxTQUFTLEVBQUUsS0FBSyxFQUFFLFVBQVUsQ0FBQyxDQUFDO1lBRTFELDBFQUEwRTtZQUMxRSwwREFBMEQ7WUFDMUQsMEVBQTBFO1lBQzFFLE1BQU0sY0FBYyxHQUFHLElBQUksSUFBSSxDQUFDLFFBQVEsQ0FDdEMsSUFBSSxFQUNKLEdBQUcsV0FBVyxVQUFVLEVBQ3hCO2dCQUNFLFlBQVksRUFBRSxzQ0FBc0MsV0FBVyxJQUFJLEtBQUssRUFBRTtnQkFDMUUsU0FBUyxFQUFFLFlBQVk7Z0JBQ3ZCLGFBQWEsRUFDWCxXQUFXLEtBQUssTUFBTTtvQkFDcEIsQ0FBQyxDQUFDLEdBQUcsQ0FBQyxhQUFhLENBQUMsTUFBTTtvQkFDMUIsQ0FBQyxDQUFDLEdBQUcsQ0FBQyxhQUFhLENBQUMsT0FBTzthQUNoQyxDQUNGLENBQUM7WUFFRiwwRUFBMEU7WUFDMUUsMERBQTBEO1lBQzFELHlFQUF5RTtZQUN6RSxzREFBc0Q7WUFDdEQsNEVBQTRFO1lBQzVFLDBFQUEwRTtZQUMxRSxNQUFNLEVBQUUsR0FBRyxJQUFJLGtDQUFjLENBQUMsSUFBSSxFQUFFLEdBQUcsV0FBVyxVQUFVLEVBQUU7Z0JBQzVELFlBQVksRUFBRSwwQkFBMEIsV0FBVyxJQUFJLEtBQUssRUFBRTtnQkFDOUQsS0FBSyxFQUFFLFNBQVM7Z0JBQ2hCLE9BQU8sRUFBRSxTQUFTO2dCQUNsQixPQUFPLEVBQUUsTUFBTSxDQUFDLE9BQU8sQ0FBQyxhQUFhO2dCQUNyQyxPQUFPLEVBQUUsR0FBRyxDQUFDLFFBQVEsQ0FBQyxPQUFPLENBQUMsRUFBRSxDQUFDO2dCQUNqQyxVQUFVLEVBQUUsR0FBRztnQkFDZixJQUFJLEVBQUUsVUFBVTtnQkFDaEIsUUFBUSxFQUFFLGNBQWM7Z0JBQ3hCLFdBQVcsRUFBRSxRQUFRO2dCQUNyQixnQkFBZ0IsRUFBRSxJQUFJLENBQUMsSUFBSSxDQUFDLFFBQVEsRUFBRSxtQkFBbUIsQ0FBQztnQkFDMUQsV0FBVyxFQUFFO29CQUNYLFdBQVcsRUFBRSxVQUFVLENBQUMsU0FBUztvQkFDakMsV0FBVyxFQUFFLFdBQVc7b0JBQ3hCLGVBQWUsRUFBRSxXQUFXLElBQUksQ0FBQyxnQkFBZ0IsTUFBTTtpQkFDeEQ7Z0JBQ0QsUUFBUSxFQUFFO29CQUNSLE1BQU0sRUFBRSxLQUFLO29CQUNiLFNBQVMsRUFBRSxJQUFJO29CQUNmLE1BQU0sRUFBRSxRQUFRO29CQUNoQixlQUFlLEVBQUU7d0JBQ2YsK0NBQStDO3dCQUMvQyxZQUFZO3FCQUNiO2lCQUNGO2FBQ0YsQ0FBQyxDQUFDO1lBRUgsMEVBQTBFO1lBQzFFLHVFQUF1RTtZQUN2RSwwRUFBMEU7WUFDMUUsTUFBTSxRQUFRLEdBQUcsR0FBRyxDQUFDLElBQUksQ0FBQyxXQUFXLENBQUMsS0FBSyxDQUFDLENBQUM7WUFFN0MsUUFBUSxDQUFDLFNBQVMsQ0FDaEIsS0FBSyxFQUNMLElBQUksVUFBVSxDQUFDLGlCQUFpQixDQUFDLEVBQUUsRUFBRSxFQUFFLEtBQUssRUFBRSxJQUFJLEVBQUUsQ0FBQyxDQUN0RCxDQUFDO1lBQ0YsUUFBUSxDQUFDLFNBQVMsQ0FDaEIsTUFBTSxFQUNOLElBQUksVUFBVSxDQUFDLGlCQUFpQixDQUFDLEVBQUUsRUFBRSxFQUFFLEtBQUssRUFBRSxJQUFJLEVBQUUsQ0FBQyxDQUN0RCxDQUFDO1FBQ0osQ0FBQztJQUNILENBQUM7Q0FDRjtBQXhKRCxrQ0F3SkMiLCJzb3VyY2VzQ29udGVudCI6WyJpbXBvcnQgKiBhcyBjZGsgZnJvbSAnYXdzLWNkay1saWInO1xuaW1wb3J0ICogYXMgbGFtYmRhIGZyb20gJ2F3cy1jZGstbGliL2F3cy1sYW1iZGEnO1xuaW1wb3J0IHsgTm9kZWpzRnVuY3Rpb24gfSBmcm9tICdhd3MtY2RrLWxpYi9hd3MtbGFtYmRhLW5vZGVqcyc7XG5pbXBvcnQgKiBhcyBhcGlnYXRld2F5IGZyb20gJ2F3cy1jZGstbGliL2F3cy1hcGlnYXRld2F5JztcbmltcG9ydCAqIGFzIHNlY3JldHNtYW5hZ2VyIGZyb20gJ2F3cy1jZGstbGliL2F3cy1zZWNyZXRzbWFuYWdlcic7XG5pbXBvcnQgKiBhcyBpYW0gZnJvbSAnYXdzLWNkay1saWIvYXdzLWlhbSc7XG5pbXBvcnQgKiBhcyBsb2dzIGZyb20gJ2F3cy1jZGstbGliL2F3cy1sb2dzJztcbmltcG9ydCB7IENvbnN0cnVjdCB9IGZyb20gJ2NvbnN0cnVjdHMnO1xuaW1wb3J0ICogYXMgZnMgZnJvbSAnZnMnO1xuaW1wb3J0ICogYXMgcGF0aCBmcm9tICdwYXRoJztcblxuZXhwb3J0IGludGVyZmFjZSBMYW1iZGFTdGFja1Byb3BzIGV4dGVuZHMgY2RrLlN0YWNrUHJvcHMge1xuICBlbnZpcm9ubWVudDogc3RyaW5nO1xufVxuXG5leHBvcnQgY2xhc3MgTGFtYmRhU3RhY2sgZXh0ZW5kcyBjZGsuU3RhY2sge1xuICBwdWJsaWMgcmVhZG9ubHkgYXBpOiBhcGlnYXRld2F5LlJlc3RBcGk7XG4gIHB1YmxpYyByZWFkb25seSBhcGlHYXRld2F5RG9tYWluOiBzdHJpbmc7XG5cbiAgY29uc3RydWN0b3Ioc2NvcGU6IENvbnN0cnVjdCwgaWQ6IHN0cmluZywgcHJvcHM6IExhbWJkYVN0YWNrUHJvcHMpIHtcbiAgICBzdXBlcihzY29wZSwgaWQsIHByb3BzKTtcblxuICAgIGNvbnN0IHsgZW52aXJvbm1lbnQgfSA9IHByb3BzO1xuXG4gICAgLy8gLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLVxuICAgIC8vIDEuIFJlZmVyZW5jZSBzZWNyZXRzIHN0b3JlZCBpbiBTZWNyZXRzIE1hbmFnZXJcbiAgICAvLyAtLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tXG4gICAgY29uc3QgYXBwU2VjcmV0cyA9IHNlY3JldHNtYW5hZ2VyLlNlY3JldC5mcm9tU2VjcmV0TmFtZVYyKFxuICAgICAgdGhpcyxcbiAgICAgICdBcHBTZWNyZXRzJyxcbiAgICAgIGBTeW50aGV0aWNTdXBhYmFzZUFwcC8ke2Vudmlyb25tZW50fS9zZWNyZXRzYFxuICAgICk7XG5cbiAgICAvLyAtLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tXG4gICAgLy8gMi4gTGFtYmRhIGV4ZWN1dGlvbiByb2xlIHdpdGggYmFzaWMgZXhlY3V0aW9uICsgU2VjcmV0cyBNYW5hZ2VyIHJlYWRcbiAgICAvLyAtLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tXG4gICAgY29uc3QgbGFtYmRhUm9sZSA9IG5ldyBpYW0uUm9sZSh0aGlzLCAnTGFtYmRhRXhlY3V0aW9uUm9sZScsIHtcbiAgICAgIGFzc3VtZWRCeTogbmV3IGlhbS5TZXJ2aWNlUHJpbmNpcGFsKCdsYW1iZGEuYW1hem9uYXdzLmNvbScpLFxuICAgICAgbWFuYWdlZFBvbGljaWVzOiBbXG4gICAgICAgIGlhbS5NYW5hZ2VkUG9saWN5LmZyb21Bd3NNYW5hZ2VkUG9saWN5TmFtZShcbiAgICAgICAgICAnc2VydmljZS1yb2xlL0FXU0xhbWJkYUJhc2ljRXhlY3V0aW9uUm9sZSdcbiAgICAgICAgKSxcbiAgICAgIF0sXG4gICAgfSk7XG5cbiAgICAvLyBBbGxvdyB0aGUgcm9sZSB0byByZWFkIHRoZSBzZWNyZXRcbiAgICBhcHBTZWNyZXRzLmdyYW50UmVhZChsYW1iZGFSb2xlKTtcblxuICAgIC8vIC0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS1cbiAgICAvLyAzLiBBUEkgR2F0ZXdheSBSZXN0QXBpIHdpdGggc3RhZ2UgXCJhcGlcIiwgQ2xvdWRXYXRjaCBsb2dnaW5nLCB0aHJvdHRsaW5nXG4gICAgLy8gLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLVxuICAgIGNvbnN0IGxvZ1JldGVudGlvbiA9XG4gICAgICBlbnZpcm9ubWVudCA9PT0gJ3Byb2QnXG4gICAgICAgID8gbG9ncy5SZXRlbnRpb25EYXlzLlRFTl9ZRUFSU1xuICAgICAgICA6IGxvZ3MuUmV0ZW50aW9uRGF5cy5PTkVfV0VFSztcblxuICAgIGNvbnN0IGFwaUxvZ0dyb3VwID0gbmV3IGxvZ3MuTG9nR3JvdXAodGhpcywgJ0FwaUdhdGV3YXlBY2Nlc3NMb2dzJywge1xuICAgICAgcmV0ZW50aW9uOiBsb2dSZXRlbnRpb24sXG4gICAgICByZW1vdmFsUG9saWN5OlxuICAgICAgICBlbnZpcm9ubWVudCA9PT0gJ3Byb2QnXG4gICAgICAgICAgPyBjZGsuUmVtb3ZhbFBvbGljeS5SRVRBSU5cbiAgICAgICAgICA6IGNkay5SZW1vdmFsUG9saWN5LkRFU1RST1ksXG4gICAgfSk7XG5cbiAgICBjb25zdCBhcGkgPSBuZXcgYXBpZ2F0ZXdheS5SZXN0QXBpKHRoaXMsICdSZXN0QXBpJywge1xuICAgICAgcmVzdEFwaU5hbWU6IGBzeW50aGV0aWMtc3VwYWJhc2UtYXBwLSR7ZW52aXJvbm1lbnR9YCxcbiAgICAgIGRlcGxveU9wdGlvbnM6IHtcbiAgICAgICAgc3RhZ2VOYW1lOiAnYXBpJyxcbiAgICAgICAgYWNjZXNzTG9nRGVzdGluYXRpb246IG5ldyBhcGlnYXRld2F5LkxvZ0dyb3VwTG9nRGVzdGluYXRpb24oYXBpTG9nR3JvdXApLFxuICAgICAgICBhY2Nlc3NMb2dGb3JtYXQ6IGFwaWdhdGV3YXkuQWNjZXNzTG9nRm9ybWF0Lmpzb25XaXRoU3RhbmRhcmRGaWVsZHMoKSxcbiAgICAgICAgbG9nZ2luZ0xldmVsOiBhcGlnYXRld2F5Lk1ldGhvZExvZ2dpbmdMZXZlbC5JTkZPLFxuICAgICAgICBkYXRhVHJhY2VFbmFibGVkOiBmYWxzZSxcbiAgICAgICAgdGhyb3R0bGluZ1JhdGVMaW1pdDogMTAwLFxuICAgICAgICB0aHJvdHRsaW5nQnVyc3RMaW1pdDogMjAwLFxuICAgICAgfSxcbiAgICAgIC8vIE5vIENPUlMgY29uZmlnIOKAlCBDbG91ZEZyb250IHByb3hpZXMgL2FwaS8qIHRvIGF2b2lkIGNyb3NzLW9yaWdpbiBpc3N1ZXNcbiAgICB9KTtcblxuICAgIHRoaXMuYXBpID0gYXBpO1xuICAgIHRoaXMuYXBpR2F0ZXdheURvbWFpbiA9IGAke2FwaS5yZXN0QXBpSWR9LmV4ZWN1dGUtYXBpLiR7dGhpcy5yZWdpb259LmFtYXpvbmF3cy5jb21gO1xuXG4gICAgLy8gLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLVxuICAgIC8vIDQuIEF1dG8tZGlzY292ZXIgTGFtYmRhIGZ1bmN0aW9ucyBmcm9tIHRoZSBsYW1iZGEvIGRpcmVjdG9yeVxuICAgIC8vIC0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS1cbiAgICAvLyBfX2Rpcm5hbWUgYXQgcnVudGltZSA9IGluZnJhL2xpYi9zdGFja3MgKGNvbXBpbGVkIEpTIGxvY2F0aW9uKVxuICAgIC8vIFJlcG8gcm9vdCBpcyB0aHJlZSBsZXZlbHMgdXA6IGluZnJhL2xpYi9zdGFja3MgLT4gaW5mcmEvbGliIC0+IGluZnJhIC0+IHJlcG8gcm9vdFxuICAgIGNvbnN0IHJlcG9Sb290ID0gcGF0aC5yZXNvbHZlKF9fZGlybmFtZSwgJy4uJywgJy4uJywgJy4uJyk7XG4gICAgY29uc3QgbGFtYmRhRGlyID0gcGF0aC5qb2luKHJlcG9Sb290LCAnbGFtYmRhJyk7XG5cbiAgICBjb25zdCBmdW5jdGlvbkRpcnMgPSBmc1xuICAgICAgLnJlYWRkaXJTeW5jKGxhbWJkYURpciwgeyB3aXRoRmlsZVR5cGVzOiB0cnVlIH0pXG4gICAgICAuZmlsdGVyKChlbnRyeSkgPT4gZW50cnkuaXNEaXJlY3RvcnkoKSlcbiAgICAgIC5tYXAoKGVudHJ5KSA9PiBlbnRyeS5uYW1lKTtcblxuICAgIGZvciAoY29uc3QgZm5EaXIgb2YgZnVuY3Rpb25EaXJzKSB7XG4gICAgICAvLyBDb252ZXJ0IGtlYmFiLWNhc2UgZGlyZWN0b3J5IG5hbWUgdG8gUGFzY2FsQ2FzZSBjb25zdHJ1Y3QgaWRcbiAgICAgIGNvbnN0IGNvbnN0cnVjdElkID0gZm5EaXJcbiAgICAgICAgLnNwbGl0KCctJylcbiAgICAgICAgLm1hcCgocGFydCkgPT4gcGFydC5jaGFyQXQoMCkudG9VcHBlckNhc2UoKSArIHBhcnQuc2xpY2UoMSkpXG4gICAgICAgIC5qb2luKCcnKTtcblxuICAgICAgY29uc3QgZW50cnlGaWxlID0gcGF0aC5qb2luKGxhbWJkYURpciwgZm5EaXIsICdpbmRleC50cycpO1xuXG4gICAgICAvLyAtLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLVxuICAgICAgLy8gNS4gQ3JlYXRlIGEgZGVkaWNhdGVkIENsb3VkV2F0Y2ggbG9nIGdyb3VwIHBlciBmdW5jdGlvblxuICAgICAgLy8gLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS1cbiAgICAgIGNvbnN0IGxhbWJkYUxvZ0dyb3VwID0gbmV3IGxvZ3MuTG9nR3JvdXAoXG4gICAgICAgIHRoaXMsXG4gICAgICAgIGAke2NvbnN0cnVjdElkfUxvZ0dyb3VwYCxcbiAgICAgICAge1xuICAgICAgICAgIGxvZ0dyb3VwTmFtZTogYC9hd3MvbGFtYmRhL3N5bnRoZXRpYy1zdXBhYmFzZS1hcHAtJHtlbnZpcm9ubWVudH0tJHtmbkRpcn1gLFxuICAgICAgICAgIHJldGVudGlvbjogbG9nUmV0ZW50aW9uLFxuICAgICAgICAgIHJlbW92YWxQb2xpY3k6XG4gICAgICAgICAgICBlbnZpcm9ubWVudCA9PT0gJ3Byb2QnXG4gICAgICAgICAgICAgID8gY2RrLlJlbW92YWxQb2xpY3kuUkVUQUlOXG4gICAgICAgICAgICAgIDogY2RrLlJlbW92YWxQb2xpY3kuREVTVFJPWSxcbiAgICAgICAgfVxuICAgICAgKTtcblxuICAgICAgLy8gLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS1cbiAgICAgIC8vIDYuIENyZWF0ZSBOb2RlanNGdW5jdGlvbiAoZXNidWlsZCBidW5kbGluZywgVHlwZVNjcmlwdClcbiAgICAgIC8vICAgIC0gcHJvamVjdFJvb3QgPSByZXBvIHJvb3QgKGVzYnVpbGQgbGl2ZXMgaW4gcmVwbyByb290IG5vZGVfbW9kdWxlcylcbiAgICAgIC8vICAgIC0gZGVwc0xvY2tGaWxlUGF0aCA9IHJlcG8gcm9vdCBwYWNrYWdlLWxvY2suanNvblxuICAgICAgLy8gICAgLSBlbnRyeSBtdXN0IGJlIHVuZGVyIHByb2plY3RSb290IChpdCBpczogbGFtYmRhLyBpcyBpbnNpZGUgcmVwbyByb290KVxuICAgICAgLy8gLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS1cbiAgICAgIGNvbnN0IGZuID0gbmV3IE5vZGVqc0Z1bmN0aW9uKHRoaXMsIGAke2NvbnN0cnVjdElkfUZ1bmN0aW9uYCwge1xuICAgICAgICBmdW5jdGlvbk5hbWU6IGBzeW50aGV0aWMtc3VwYWJhc2UtYXBwLSR7ZW52aXJvbm1lbnR9LSR7Zm5EaXJ9YCxcbiAgICAgICAgZW50cnk6IGVudHJ5RmlsZSxcbiAgICAgICAgaGFuZGxlcjogJ2hhbmRsZXInLFxuICAgICAgICBydW50aW1lOiBsYW1iZGEuUnVudGltZS5OT0RFSlNfTEFURVNULFxuICAgICAgICB0aW1lb3V0OiBjZGsuRHVyYXRpb24uc2Vjb25kcygzMCksXG4gICAgICAgIG1lbW9yeVNpemU6IDUxMixcbiAgICAgICAgcm9sZTogbGFtYmRhUm9sZSxcbiAgICAgICAgbG9nR3JvdXA6IGxhbWJkYUxvZ0dyb3VwLFxuICAgICAgICBwcm9qZWN0Um9vdDogcmVwb1Jvb3QsXG4gICAgICAgIGRlcHNMb2NrRmlsZVBhdGg6IHBhdGguam9pbihyZXBvUm9vdCwgJ3BhY2thZ2UtbG9jay5qc29uJyksXG4gICAgICAgIGVudmlyb25tZW50OiB7XG4gICAgICAgICAgU0VDUkVUU19BUk46IGFwcFNlY3JldHMuc2VjcmV0QXJuLFxuICAgICAgICAgIEVOVklST05NRU5UOiBlbnZpcm9ubWVudCxcbiAgICAgICAgICBBUElfR0FURVdBWV9VUkw6IGBodHRwczovLyR7dGhpcy5hcGlHYXRld2F5RG9tYWlufS9hcGlgLFxuICAgICAgICB9LFxuICAgICAgICBidW5kbGluZzoge1xuICAgICAgICAgIG1pbmlmeTogZmFsc2UsXG4gICAgICAgICAgc291cmNlTWFwOiB0cnVlLFxuICAgICAgICAgIHRhcmdldDogJ25vZGUxOCcsXG4gICAgICAgICAgZXh0ZXJuYWxNb2R1bGVzOiBbXG4gICAgICAgICAgICAvLyBhd3Mtc2RrIHYzIGlzIHByb3ZpZGVkIGJ5IHRoZSBMYW1iZGEgcnVudGltZVxuICAgICAgICAgICAgJ0Bhd3Mtc2RrLyonLFxuICAgICAgICAgIF0sXG4gICAgICAgIH0sXG4gICAgICB9KTtcblxuICAgICAgLy8gLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS1cbiAgICAgIC8vIDcuIFdpcmUgZWFjaCBmdW5jdGlvbiB0byBBUEkgR2F0ZXdheTogLzxmbi1kaXItbmFtZT4gd2l0aCBHRVQgKyBQT1NUXG4gICAgICAvLyAtLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLVxuICAgICAgY29uc3QgcmVzb3VyY2UgPSBhcGkucm9vdC5hZGRSZXNvdXJjZShmbkRpcik7XG5cbiAgICAgIHJlc291cmNlLmFkZE1ldGhvZChcbiAgICAgICAgJ0dFVCcsXG4gICAgICAgIG5ldyBhcGlnYXRld2F5LkxhbWJkYUludGVncmF0aW9uKGZuLCB7IHByb3h5OiB0cnVlIH0pXG4gICAgICApO1xuICAgICAgcmVzb3VyY2UuYWRkTWV0aG9kKFxuICAgICAgICAnUE9TVCcsXG4gICAgICAgIG5ldyBhcGlnYXRld2F5LkxhbWJkYUludGVncmF0aW9uKGZuLCB7IHByb3h5OiB0cnVlIH0pXG4gICAgICApO1xuICAgIH1cbiAgfVxufVxuIl19