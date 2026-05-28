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

    // 1. Reference existing secret in Secrets Manager
    const appSecrets = secretsmanager.Secret.fromSecretNameV2(
      this,
      'AppSecrets',
      `synthetic-supabase-app/${environment}/secrets`
    );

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

      const fn = new NodejsFunction(this, `Fn${pascalName}`, {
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
