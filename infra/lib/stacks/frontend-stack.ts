import * as cdk from 'aws-cdk-lib';
import * as cloudfront from 'aws-cdk-lib/aws-cloudfront';
import * as origins from 'aws-cdk-lib/aws-cloudfront-origins';
import * as s3deploy from 'aws-cdk-lib/aws-s3-deployment';
import { CloudFrontToS3 } from '@aws-solutions-constructs/aws-cloudfront-s3';
import { Construct } from 'constructs';

export interface FrontendStackProps extends cdk.StackProps {
  environment: string;
  buildOutputPath: string; // e.g. "../dist"
  apiGatewayDomain: string;
}

export class FrontendStack extends cdk.Stack {
  public readonly distributionDomainName: string;

  constructor(scope: Construct, id: string, props: FrontendStackProps) {
    super(scope, id, props);

    const { environment, buildOutputPath, apiGatewayDomain } = props;

    // ---------------------------------------------------------------
    // 1. CSP CloudFront Function (permissive policy for third-party
    //    CDNs and APIs)
    // ---------------------------------------------------------------
    const cspFunction = new cloudfront.Function(this, 'CspFunction', {
      functionName: `csp-headers-${environment}`,
      runtime: cloudfront.FunctionRuntime.JS_2_0,
      code: cloudfront.FunctionCode.fromInline(`
function handler(event) {
  var response = event.response;
  var headers = response.headers;
  headers['content-security-policy'] = {
    value: [
      "default-src 'self'",
      "script-src 'self' 'unsafe-inline' 'unsafe-eval' https: blob:",
      "style-src 'self' 'unsafe-inline' https:",
      "img-src 'self' data: https: blob:",
      "font-src 'self' data: https:",
      "connect-src 'self' https: wss:",
      "media-src 'self' https: blob:",
      "object-src 'none'",
      "frame-src 'self' https:",
      "worker-src 'self' blob:",
      "frame-ancestors 'self'",
      "form-action 'self'"
    ].join('; ')
  };
  headers['x-content-type-options'] = { value: 'nosniff' };
  headers['x-frame-options'] = { value: 'SAMEORIGIN' };
  headers['x-xss-protection'] = { value: '1; mode=block' };
  headers['referrer-policy'] = { value: 'strict-origin-when-cross-origin' };
  return response;
}
      `.trim()),
    });

    // ---------------------------------------------------------------
    // 2. CloudFrontToS3 solution construct — creates the S3 bucket
    //    and CloudFront distribution with OAC automatically.
    //    We supply additional distribution props for:
    //      - SPA error responses (403/404 → /index.html)
    //      - Price class, HTTP versions, TLS policy
    //      - The CSP CloudFront Function on the default behaviour
    // ---------------------------------------------------------------
    const { cloudFrontWebDistribution, s3BucketInterface } =
      new CloudFrontToS3(this, 'CloudFrontToS3', {
        insertHttpSecurityHeaders: false, // we add our own CSP function
        cloudFrontDistributionProps: {
          defaultBehavior: {
            functionAssociations: [
              {
                function: cspFunction,
                eventType: cloudfront.FunctionEventType.VIEWER_RESPONSE,
              },
            ],
          },
          errorResponses: [
            {
              httpStatus: 403,
              responseHttpStatus: 200,
              responsePagePath: '/index.html',
              ttl: cdk.Duration.seconds(0),
            },
            {
              httpStatus: 404,
              responseHttpStatus: 200,
              responsePagePath: '/index.html',
              ttl: cdk.Duration.seconds(0),
            },
          ],
          priceClass: cloudfront.PriceClass.PRICE_CLASS_100,
          httpVersion: cloudfront.HttpVersion.HTTP2_AND_3,
          minimumProtocolVersion:
            cloudfront.SecurityPolicyProtocol.TLS_V1_2_2021,
        },
      });

    // ---------------------------------------------------------------
    // 3. /api/* behaviour → API Gateway origin
    //    - HTTPS only
    //    - Caching disabled
    //    - All viewer headers forwarded (except Host)
    //    - All HTTP methods forwarded
    // ---------------------------------------------------------------
    const apiOrigin = new origins.HttpOrigin(apiGatewayDomain, {
      protocolPolicy: cloudfront.OriginProtocolPolicy.HTTPS_ONLY,
      originPath: '',
    });

    cloudFrontWebDistribution.addBehavior('/api/*', apiOrigin, {
      allowedMethods: cloudfront.AllowedMethods.ALLOW_ALL,
      cachePolicy: cloudfront.CachePolicy.CACHING_DISABLED,
      originRequestPolicy:
        cloudfront.OriginRequestPolicy.ALL_VIEWER_EXCEPT_HOST_HEADER,
      viewerProtocolPolicy:
        cloudfront.ViewerProtocolPolicy.HTTPS_ONLY,
    });

    // ---------------------------------------------------------------
    // 4. Deploy build artefacts to S3 with CloudFront invalidation
    // ---------------------------------------------------------------
    new s3deploy.BucketDeployment(this, 'DeployWebsite', {
      sources: [s3deploy.Source.asset(buildOutputPath)],
      destinationBucket: s3BucketInterface as cdk.aws_s3.IBucket,
      distribution: cloudFrontWebDistribution,
      distributionPaths: ['/*'],
    });

    this.distributionDomainName =
      cloudFrontWebDistribution.distributionDomainName;

    // ---------------------------------------------------------------
    // 5. Stack outputs
    // ---------------------------------------------------------------
    new cdk.CfnOutput(this, 'CloudFrontURL', {
      value: `https://${this.distributionDomainName}`,
      description: 'CloudFront distribution URL',
      exportName: `${id}-CloudFrontURL`,
    });
  }
}
