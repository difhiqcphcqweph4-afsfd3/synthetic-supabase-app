#!/usr/bin/env node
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
const cdk = __importStar(require("aws-cdk-lib"));
const os = __importStar(require("os"));
const path = __importStar(require("path"));
const lambda_stack_1 = require("../lib/stacks/lambda-stack");
const frontend_stack_1 = require("../lib/stacks/frontend-stack");
const app = new cdk.App();
// Resolve environment: CDK context > default to preview-<username>
const environment = app.node.tryGetContext('environment') ??
    `preview-${os.userInfo().username}`;
const env = {
    account: process.env.CDK_DEFAULT_ACCOUNT,
    region: process.env.CDK_DEFAULT_REGION ?? 'us-east-1',
};
// ---------------------------------------------------------------
// 1. Lambda Stack (API Gateway + Lambda functions)
// ---------------------------------------------------------------
const lambdaStack = new lambda_stack_1.LambdaStack(app, 'LambdaStack', {
    environment,
    env,
    tags: {
        Project: 'SyntheticSupabaseApp',
        ManagedBy: 'CDK',
        Environment: environment,
    },
});
// ---------------------------------------------------------------
// 2. Frontend Stack (S3 + CloudFront + /api/* proxy)
//    Depends on LambdaStack for the API Gateway domain.
//    buildOutputPath is relative to infra/bin/ → ../dist resolves
//    to the repo-root dist/ folder.
// ---------------------------------------------------------------
const frontendStack = new frontend_stack_1.FrontendStack(app, 'FrontendStack', {
    environment,
    buildOutputPath: path.join(__dirname, '..', '..', 'dist'),
    apiGatewayDomain: lambdaStack.apiGatewayDomain,
    env,
    tags: {
        Project: 'SyntheticSupabaseApp',
        ManagedBy: 'CDK',
        Environment: environment,
    },
});
// Explicit dependency: FrontendStack must be deployed after LambdaStack
frontendStack.addDependency(lambdaStack);
//# sourceMappingURL=data:application/json;base64,eyJ2ZXJzaW9uIjozLCJmaWxlIjoiaW5mcmEuanMiLCJzb3VyY2VSb290IjoiIiwic291cmNlcyI6WyJpbmZyYS50cyJdLCJuYW1lcyI6W10sIm1hcHBpbmdzIjoiOzs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7QUFDQSxpREFBbUM7QUFDbkMsdUNBQXlCO0FBQ3pCLDJDQUE2QjtBQUM3Qiw2REFBeUQ7QUFDekQsaUVBQTZEO0FBRTdELE1BQU0sR0FBRyxHQUFHLElBQUksR0FBRyxDQUFDLEdBQUcsRUFBRSxDQUFDO0FBRTFCLG1FQUFtRTtBQUNuRSxNQUFNLFdBQVcsR0FDZCxHQUFHLENBQUMsSUFBSSxDQUFDLGFBQWEsQ0FBQyxhQUFhLENBQXdCO0lBQzdELFdBQVcsRUFBRSxDQUFDLFFBQVEsRUFBRSxDQUFDLFFBQVEsRUFBRSxDQUFDO0FBRXRDLE1BQU0sR0FBRyxHQUFvQjtJQUMzQixPQUFPLEVBQUUsT0FBTyxDQUFDLEdBQUcsQ0FBQyxtQkFBbUI7SUFDeEMsTUFBTSxFQUFFLE9BQU8sQ0FBQyxHQUFHLENBQUMsa0JBQWtCLElBQUksV0FBVztDQUN0RCxDQUFDO0FBRUYsa0VBQWtFO0FBQ2xFLG1EQUFtRDtBQUNuRCxrRUFBa0U7QUFDbEUsTUFBTSxXQUFXLEdBQUcsSUFBSSwwQkFBVyxDQUFDLEdBQUcsRUFBRSxhQUFhLEVBQUU7SUFDdEQsV0FBVztJQUNYLEdBQUc7SUFDSCxJQUFJLEVBQUU7UUFDSixPQUFPLEVBQUUsc0JBQXNCO1FBQy9CLFNBQVMsRUFBRSxLQUFLO1FBQ2hCLFdBQVcsRUFBRSxXQUFXO0tBQ3pCO0NBQ0YsQ0FBQyxDQUFDO0FBRUgsa0VBQWtFO0FBQ2xFLHFEQUFxRDtBQUNyRCx3REFBd0Q7QUFDeEQsa0VBQWtFO0FBQ2xFLG9DQUFvQztBQUNwQyxrRUFBa0U7QUFDbEUsTUFBTSxhQUFhLEdBQUcsSUFBSSw4QkFBYSxDQUFDLEdBQUcsRUFBRSxlQUFlLEVBQUU7SUFDNUQsV0FBVztJQUNYLGVBQWUsRUFBRSxJQUFJLENBQUMsSUFBSSxDQUFDLFNBQVMsRUFBRSxJQUFJLEVBQUUsSUFBSSxFQUFFLE1BQU0sQ0FBQztJQUN6RCxnQkFBZ0IsRUFBRSxXQUFXLENBQUMsZ0JBQWdCO0lBQzlDLEdBQUc7SUFDSCxJQUFJLEVBQUU7UUFDSixPQUFPLEVBQUUsc0JBQXNCO1FBQy9CLFNBQVMsRUFBRSxLQUFLO1FBQ2hCLFdBQVcsRUFBRSxXQUFXO0tBQ3pCO0NBQ0YsQ0FBQyxDQUFDO0FBRUgsd0VBQXdFO0FBQ3hFLGFBQWEsQ0FBQyxhQUFhLENBQUMsV0FBVyxDQUFDLENBQUMiLCJzb3VyY2VzQ29udGVudCI6WyIjIS91c3IvYmluL2VudiBub2RlXG5pbXBvcnQgKiBhcyBjZGsgZnJvbSAnYXdzLWNkay1saWInO1xuaW1wb3J0ICogYXMgb3MgZnJvbSAnb3MnO1xuaW1wb3J0ICogYXMgcGF0aCBmcm9tICdwYXRoJztcbmltcG9ydCB7IExhbWJkYVN0YWNrIH0gZnJvbSAnLi4vbGliL3N0YWNrcy9sYW1iZGEtc3RhY2snO1xuaW1wb3J0IHsgRnJvbnRlbmRTdGFjayB9IGZyb20gJy4uL2xpYi9zdGFja3MvZnJvbnRlbmQtc3RhY2snO1xuXG5jb25zdCBhcHAgPSBuZXcgY2RrLkFwcCgpO1xuXG4vLyBSZXNvbHZlIGVudmlyb25tZW50OiBDREsgY29udGV4dCA+IGRlZmF1bHQgdG8gcHJldmlldy08dXNlcm5hbWU+XG5jb25zdCBlbnZpcm9ubWVudDogc3RyaW5nID1cbiAgKGFwcC5ub2RlLnRyeUdldENvbnRleHQoJ2Vudmlyb25tZW50JykgYXMgc3RyaW5nIHwgdW5kZWZpbmVkKSA/P1xuICBgcHJldmlldy0ke29zLnVzZXJJbmZvKCkudXNlcm5hbWV9YDtcblxuY29uc3QgZW52OiBjZGsuRW52aXJvbm1lbnQgPSB7XG4gIGFjY291bnQ6IHByb2Nlc3MuZW52LkNES19ERUZBVUxUX0FDQ09VTlQsXG4gIHJlZ2lvbjogcHJvY2Vzcy5lbnYuQ0RLX0RFRkFVTFRfUkVHSU9OID8/ICd1cy1lYXN0LTEnLFxufTtcblxuLy8gLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tXG4vLyAxLiBMYW1iZGEgU3RhY2sgKEFQSSBHYXRld2F5ICsgTGFtYmRhIGZ1bmN0aW9ucylcbi8vIC0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLVxuY29uc3QgbGFtYmRhU3RhY2sgPSBuZXcgTGFtYmRhU3RhY2soYXBwLCAnTGFtYmRhU3RhY2snLCB7XG4gIGVudmlyb25tZW50LFxuICBlbnYsXG4gIHRhZ3M6IHtcbiAgICBQcm9qZWN0OiAnU3ludGhldGljU3VwYWJhc2VBcHAnLFxuICAgIE1hbmFnZWRCeTogJ0NESycsXG4gICAgRW52aXJvbm1lbnQ6IGVudmlyb25tZW50LFxuICB9LFxufSk7XG5cbi8vIC0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLVxuLy8gMi4gRnJvbnRlbmQgU3RhY2sgKFMzICsgQ2xvdWRGcm9udCArIC9hcGkvKiBwcm94eSlcbi8vICAgIERlcGVuZHMgb24gTGFtYmRhU3RhY2sgZm9yIHRoZSBBUEkgR2F0ZXdheSBkb21haW4uXG4vLyAgICBidWlsZE91dHB1dFBhdGggaXMgcmVsYXRpdmUgdG8gaW5mcmEvYmluLyDihpIgLi4vZGlzdCByZXNvbHZlc1xuLy8gICAgdG8gdGhlIHJlcG8tcm9vdCBkaXN0LyBmb2xkZXIuXG4vLyAtLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS1cbmNvbnN0IGZyb250ZW5kU3RhY2sgPSBuZXcgRnJvbnRlbmRTdGFjayhhcHAsICdGcm9udGVuZFN0YWNrJywge1xuICBlbnZpcm9ubWVudCxcbiAgYnVpbGRPdXRwdXRQYXRoOiBwYXRoLmpvaW4oX19kaXJuYW1lLCAnLi4nLCAnLi4nLCAnZGlzdCcpLFxuICBhcGlHYXRld2F5RG9tYWluOiBsYW1iZGFTdGFjay5hcGlHYXRld2F5RG9tYWluLFxuICBlbnYsXG4gIHRhZ3M6IHtcbiAgICBQcm9qZWN0OiAnU3ludGhldGljU3VwYWJhc2VBcHAnLFxuICAgIE1hbmFnZWRCeTogJ0NESycsXG4gICAgRW52aXJvbm1lbnQ6IGVudmlyb25tZW50LFxuICB9LFxufSk7XG5cbi8vIEV4cGxpY2l0IGRlcGVuZGVuY3k6IEZyb250ZW5kU3RhY2sgbXVzdCBiZSBkZXBsb3llZCBhZnRlciBMYW1iZGFTdGFja1xuZnJvbnRlbmRTdGFjay5hZGREZXBlbmRlbmN5KGxhbWJkYVN0YWNrKTtcbiJdfQ==