import * as cdk from 'aws-cdk-lib';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import { NodejsFunction } from 'aws-cdk-lib/aws-lambda-nodejs';
import * as apigateway from 'aws-cdk-lib/aws-apigateway';
import * as secretsmanager from 'aws-cdk-lib/aws-secretsmanager';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as logs from 'aws-cdk-lib/aws-logs';
import { Construct } from 'constructs';
import * as fs from 'fs';
import * as path from 'path';

export interface LambdaStackProps extends cdk.StackProps {
  environment: string;
}

export class LambdaStack extends cdk.Stack {
  public readonly api: apigateway.RestApi;
  public readonly apiGatewayDomain: string;

  constructor(scope: Construct, id: string, props: LambdaStackProps) {
    super(scope, id, props);

    const { environment } = props;

    // -------------------------------------------------------------------------
    // 1. Reference secrets stored in Secrets Manager
    // -------------------------------------------------------------------------
    const appSecrets = secretsmanager.Secret.fromSecretNameV2(
      this,
      'AppSecrets',
      `SyntheticSupabaseApp/${environment}/secrets`
    );

    // -------------------------------------------------------------------------
    // 2. Lambda execution role with basic execution + Secrets Manager read
    // -------------------------------------------------------------------------
    const lambdaRole = new iam.Role(this, 'LambdaExecutionRole', {
      assumedBy: new iam.ServicePrincipal('lambda.amazonaws.com'),
      managedPolicies: [
        iam.ManagedPolicy.fromAwsManagedPolicyName(
          'service-role/AWSLambdaBasicExecutionRole'
        ),
      ],
    });

    // Allow the role to read the secret
    appSecrets.grantRead(lambdaRole);

    // -------------------------------------------------------------------------
    // 3. API Gateway RestApi with stage "api", CloudWatch logging, throttling
    // -------------------------------------------------------------------------
    const logRetention =
      environment === 'prod'
        ? logs.RetentionDays.TEN_YEARS
        : logs.RetentionDays.ONE_WEEK;

    const apiLogGroup = new logs.LogGroup(this, 'ApiGatewayAccessLogs', {
      retention: logRetention,
      removalPolicy:
        environment === 'prod'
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
      const lambdaLogGroup = new logs.LogGroup(
        this,
        `${constructId}LogGroup`,
        {
          logGroupName: `/aws/lambda/synthetic-supabase-app-${environment}-${fnDir}`,
          retention: logRetention,
          removalPolicy:
            environment === 'prod'
              ? cdk.RemovalPolicy.RETAIN
              : cdk.RemovalPolicy.DESTROY,
        }
      );

      // -----------------------------------------------------------------------
      // 6. Create NodejsFunction (esbuild bundling, TypeScript)
      //    - projectRoot = repo root (esbuild lives in repo root node_modules)
      //    - depsLockFilePath = repo root package-lock.json
      //    - entry must be under projectRoot (it is: lambda/ is inside repo root)
      // -----------------------------------------------------------------------
      const fn = new NodejsFunction(this, `${constructId}Function`, {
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

      resource.addMethod(
        'GET',
        new apigateway.LambdaIntegration(fn, { proxy: true })
      );
      resource.addMethod(
        'POST',
        new apigateway.LambdaIntegration(fn, { proxy: true })
      );
    }
  }
}
