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
    // 1. Reference Secrets Manager secret (created externally before deploy)
    // -------------------------------------------------------------------------
    const appSecret = secretsmanager.Secret.fromSecretNameV2(
      this,
      'AppSecrets',
      `SyntheticSupabaseApp/${environment}/secrets`,
    );

    // -------------------------------------------------------------------------
    // 2. Lambda execution role with AWSLambdaBasicExecutionRole + Secrets read
    // -------------------------------------------------------------------------
    const lambdaRole = new iam.Role(this, 'LambdaExecutionRole', {
      assumedBy: new iam.ServicePrincipal('lambda.amazonaws.com'),
      managedPolicies: [
        iam.ManagedPolicy.fromAwsManagedPolicyName(
          'service-role/AWSLambdaBasicExecutionRole',
        ),
      ],
    });

    // Allow the role to read the secret
    appSecret.grantRead(lambdaRole);

    // -------------------------------------------------------------------------
    // 3. API Gateway RestApi — stage name MUST be "api"
    //    No CORS config needed: CloudFront proxies /api/* to avoid cross-origin issues.
    // -------------------------------------------------------------------------
    const logGroup = new logs.LogGroup(this, 'ApiGatewayAccessLogs', {
      retention:
        environment === 'prod'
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
      const fnLogRetention =
        environment === 'prod'
          ? logs.RetentionDays.TEN_YEARS
          : logs.RetentionDays.ONE_WEEK;

      // -----------------------------------------------------------------------
      // 5. NodejsFunction — esbuild bundles TypeScript automatically
      //    projectRoot points to repo root so entry paths under lambda/ are valid.
      // -----------------------------------------------------------------------
      const fn = new NodejsFunction(this, `Fn${logicalId}`, {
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
