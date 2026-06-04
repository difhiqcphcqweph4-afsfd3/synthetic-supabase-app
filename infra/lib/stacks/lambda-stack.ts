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

    const deploymentId = 'synthetic-supabase-app-1780611001';
    const isProd = props.environment === 'prod';

    // 1. Reference the secret by name
    const appSecret = secretsmanager.Secret.fromSecretNameV2(
      this,
      'AppSecrets',
      `Armadillo/${deploymentId}/secrets`
    );

    // 2. Lambda execution role with basic execution + Secrets Manager read
    const lambdaRole = new iam.Role(this, 'LambdaExecutionRole', {
      assumedBy: new iam.ServicePrincipal('lambda.amazonaws.com'),
      managedPolicies: [
        iam.ManagedPolicy.fromAwsManagedPolicyName('service-role/AWSLambdaBasicExecutionRole'),
      ],
    });

    appSecret.grantRead(lambdaRole);

    // 4. Create API Gateway RestApi with stage "api", CloudWatch logging, throttling
    const logGroup = new logs.LogGroup(this, 'ApiGatewayAccessLogs', {
      retention: isProd ? logs.RetentionDays.TEN_YEARS : logs.RetentionDays.ONE_WEEK,
      removalPolicy: cdk.RemovalPolicy.DESTROY,
    });

    this.api = new apigateway.RestApi(this, 'AppApi', {
      restApiName: `${id}-api`,
      deployOptions: {
        stageName: 'api',
        accessLogDestination: new apigateway.LogGroupLogDestination(logGroup),
        accessLogFormat: apigateway.AccessLogFormat.jsonWithStandardFields(),
        throttlingRateLimit: 100,
        throttlingBurstLimit: 200,
        loggingLevel: apigateway.MethodLoggingLevel.INFO,
      },
      cloudWatchRole: true,
    });

    this.apiGatewayDomain = `${this.api.restApiId}.execute-api.${this.region}.amazonaws.com`;

    // 5. Auto-discover functions from the lambda/ directory
    // projectRoot must be the monorepo root (one level above infra/)
    const projectRoot = path.join(__dirname, '..', '..', '..');
    const lambdaBaseDir = path.join(projectRoot, 'lambda');
    const functionDirs = fs.readdirSync(lambdaBaseDir).filter((entry) => {
      const fullPath = path.join(lambdaBaseDir, entry);
      return fs.statSync(fullPath).isDirectory();
    });

    // 6. For each function: create NodejsFunction + API Gateway resource + POST/GET methods
    for (const fnDir of functionDirs) {
      const entryFile = path.join(lambdaBaseDir, fnDir, 'index.ts');
      if (!fs.existsSync(entryFile)) continue;

      // Convert directory name (kebab-case) to a PascalCase logical ID
      const logicalId = fnDir
        .split('-')
        .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
        .join('');

      const fnLogGroup = new logs.LogGroup(this, `${logicalId}LogGroup`, {
        logGroupName: `/aws/lambda/${deploymentId}-${fnDir}`,
        retention: isProd ? logs.RetentionDays.TEN_YEARS : logs.RetentionDays.ONE_WEEK,
        removalPolicy: cdk.RemovalPolicy.DESTROY,
      });

      // Keep function name within 64 chars: deploymentId (35) + "-" + fnDir (max 27)
      const functionName = `${deploymentId}-${fnDir}`;

      const fn = new NodejsFunction(this, `${logicalId}Function`, {
        functionName,
        entry: entryFile,
        handler: 'handler',
        runtime: lambda.Runtime.NODEJS_LATEST,
        timeout: cdk.Duration.seconds(30),
        memorySize: 512,
        role: lambdaRole,
        logGroup: fnLogGroup,
        // projectRoot tells NodejsFunction where the monorepo root is so it can
        // find the entry file and resolve dependencies outside the infra/ dir.
        projectRoot,
        environment: {
          SECRETS_ARN: appSecret.secretArn,
          ENVIRONMENT: props.environment,
          API_GATEWAY_URL: `https://${this.apiGatewayDomain}/api`,
        },
        bundling: {
          minify: true,
          sourceMap: true,
          target: 'node20',
          externalModules: ['@aws-sdk/*'],
        },
      });

      // Create API Gateway resource at /{fnDir} and add POST + GET methods
      const resource = this.api.root.addResource(fnDir);
      resource.addMethod('POST', new apigateway.LambdaIntegration(fn));
      resource.addMethod('GET', new apigateway.LambdaIntegration(fn));
    }
  }
}
