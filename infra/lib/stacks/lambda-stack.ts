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
    const isProd = environment === 'prod';

    // ---------------------------------------------------------------
    // 1. Reference the secret stored in Secrets Manager
    // ---------------------------------------------------------------
    const appSecret = secretsmanager.Secret.fromSecretNameV2(
      this,
      'AppSecrets',
      `SyntheticSupabaseApp/${environment}/secrets`,
    );

    // ---------------------------------------------------------------
    // 2. Lambda execution role
    // ---------------------------------------------------------------
    const lambdaRole = new iam.Role(this, 'LambdaExecutionRole', {
      assumedBy: new iam.ServicePrincipal('lambda.amazonaws.com'),
      managedPolicies: [
        iam.ManagedPolicy.fromAwsManagedPolicyName(
          'service-role/AWSLambdaBasicExecutionRole',
        ),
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
      const fnLogGroup = new logs.LogGroup(
        this,
        `${logicalId}LogGroup`,
        {
          logGroupName: `/aws/lambda/synthetic-supabase-app-${environment}-${fnDir}`,
          retention: isProd
            ? logs.RetentionDays.TEN_YEARS
            : logs.RetentionDays.ONE_WEEK,
          removalPolicy: cdk.RemovalPolicy.DESTROY,
        },
      );

      // ---------------------------------------------------------------
      // 5. NodejsFunction — esbuild bundles TypeScript automatically
      //    projectRoot must cover both infra/ and lambda/ directories,
      //    so we set it to the repo root.
      // ---------------------------------------------------------------
      const fn = new NodejsFunction(this, `${logicalId}Function`, {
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
      resource.addMethod(
        'GET',
        new apigateway.LambdaIntegration(fn, { proxy: true }),
      );
      resource.addMethod(
        'POST',
        new apigateway.LambdaIntegration(fn, { proxy: true }),
      );
    }
  }
}
