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

    // 1. Reference secrets from Secrets Manager
    const appSecrets = secretsmanager.Secret.fromSecretNameV2(
      this,
      'AppSecrets',
      `synthetic-supabase-app/${environment}/secrets`
    );

    // 2. Create Lambda execution role with AWSLambdaBasicExecutionRole + Secrets Manager read
    const lambdaRole = new iam.Role(this, 'LambdaExecutionRole', {
      assumedBy: new iam.ServicePrincipal('lambda.amazonaws.com'),
      managedPolicies: [
        iam.ManagedPolicy.fromAwsManagedPolicyName(
          'service-role/AWSLambdaBasicExecutionRole'
        ),
      ],
    });

    // Grant Secrets Manager read access
    appSecrets.grantRead(lambdaRole);

    // 4. Create API Gateway RestApi with stage "api", CloudWatch logging, throttling
    const logGroup = new logs.LogGroup(this, 'ApiGatewayAccessLogs', {
      retention:
        environment === 'prod'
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
    const logRetention =
      environment === 'prod'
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

      const fn = new NodejsFunction(this, `${logicalId}Function`, {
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
      resource.addMethod(
        'GET',
        new apigateway.LambdaIntegration(fn, {
          proxy: true,
        })
      );

      // Add POST method
      resource.addMethod(
        'POST',
        new apigateway.LambdaIntegration(fn, {
          proxy: true,
        })
      );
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
