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
const lambda_stack_js_1 = require("../lib/stacks/lambda-stack.js");
const frontend_stack_js_1 = require("../lib/stacks/frontend-stack.js");
const app = new cdk.App();
// Resolve environment from CDK context, or fall back to "preview-<whoami>"
const environment = app.node.tryGetContext('environment') ??
    `preview-${os.userInfo().username}`;
const env = {
    account: process.env.CDK_DEFAULT_ACCOUNT,
    region: process.env.CDK_DEFAULT_REGION ?? 'us-east-1',
};
// -------------------------------------------------------------------------
// 1. Lambda + API Gateway stack
// -------------------------------------------------------------------------
const lambdaStack = new lambda_stack_js_1.LambdaStack(app, `LambdaStack-${environment}`, {
    environment,
    env,
});
// -------------------------------------------------------------------------
// 2. Frontend stack (S3 + CloudFront + /api/* proxy to API Gateway)
//    Depends on LambdaStack for the API Gateway domain
// -------------------------------------------------------------------------
const buildOutputPath = path.resolve(__dirname, '..', '..', 'dist');
const frontendStack = new frontend_stack_js_1.FrontendStack(app, `FrontendStack-${environment}`, {
    environment,
    buildOutputPath,
    apiGatewayDomain: lambdaStack.apiGatewayDomain,
    env,
});
// FrontendStack must be deployed after LambdaStack
frontendStack.addDependency(lambdaStack);
// -------------------------------------------------------------------------
// 3. Shared tags for all stacks
// -------------------------------------------------------------------------
const tags = {
    Project: 'synthetic-supabase-app',
    ManagedBy: 'CDK',
    Environment: environment,
};
for (const [key, value] of Object.entries(tags)) {
    cdk.Tags.of(app).add(key, value);
}
//# sourceMappingURL=data:application/json;base64,eyJ2ZXJzaW9uIjozLCJmaWxlIjoiaW5mcmEuanMiLCJzb3VyY2VSb290IjoiIiwic291cmNlcyI6WyJpbmZyYS50cyJdLCJuYW1lcyI6W10sIm1hcHBpbmdzIjoiOzs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7QUFDQSxpREFBbUM7QUFDbkMsdUNBQXlCO0FBQ3pCLDJDQUE2QjtBQUM3QixtRUFBNEQ7QUFDNUQsdUVBQWdFO0FBRWhFLE1BQU0sR0FBRyxHQUFHLElBQUksR0FBRyxDQUFDLEdBQUcsRUFBRSxDQUFDO0FBRTFCLDJFQUEyRTtBQUMzRSxNQUFNLFdBQVcsR0FDZCxHQUFHLENBQUMsSUFBSSxDQUFDLGFBQWEsQ0FBQyxhQUFhLENBQXdCO0lBQzdELFdBQVcsRUFBRSxDQUFDLFFBQVEsRUFBRSxDQUFDLFFBQVEsRUFBRSxDQUFDO0FBRXRDLE1BQU0sR0FBRyxHQUFHO0lBQ1YsT0FBTyxFQUFFLE9BQU8sQ0FBQyxHQUFHLENBQUMsbUJBQW1CO0lBQ3hDLE1BQU0sRUFBRSxPQUFPLENBQUMsR0FBRyxDQUFDLGtCQUFrQixJQUFJLFdBQVc7Q0FDdEQsQ0FBQztBQUVGLDRFQUE0RTtBQUM1RSxnQ0FBZ0M7QUFDaEMsNEVBQTRFO0FBQzVFLE1BQU0sV0FBVyxHQUFHLElBQUksNkJBQVcsQ0FBQyxHQUFHLEVBQUUsZUFBZSxXQUFXLEVBQUUsRUFBRTtJQUNyRSxXQUFXO0lBQ1gsR0FBRztDQUNKLENBQUMsQ0FBQztBQUVILDRFQUE0RTtBQUM1RSxvRUFBb0U7QUFDcEUsdURBQXVEO0FBQ3ZELDRFQUE0RTtBQUM1RSxNQUFNLGVBQWUsR0FBRyxJQUFJLENBQUMsT0FBTyxDQUFDLFNBQVMsRUFBRSxJQUFJLEVBQUUsSUFBSSxFQUFFLE1BQU0sQ0FBQyxDQUFDO0FBRXBFLE1BQU0sYUFBYSxHQUFHLElBQUksaUNBQWEsQ0FBQyxHQUFHLEVBQUUsaUJBQWlCLFdBQVcsRUFBRSxFQUFFO0lBQzNFLFdBQVc7SUFDWCxlQUFlO0lBQ2YsZ0JBQWdCLEVBQUUsV0FBVyxDQUFDLGdCQUFnQjtJQUM5QyxHQUFHO0NBQ0osQ0FBQyxDQUFDO0FBRUgsbURBQW1EO0FBQ25ELGFBQWEsQ0FBQyxhQUFhLENBQUMsV0FBVyxDQUFDLENBQUM7QUFFekMsNEVBQTRFO0FBQzVFLGdDQUFnQztBQUNoQyw0RUFBNEU7QUFDNUUsTUFBTSxJQUFJLEdBQTJCO0lBQ25DLE9BQU8sRUFBRSx3QkFBd0I7SUFDakMsU0FBUyxFQUFFLEtBQUs7SUFDaEIsV0FBVyxFQUFFLFdBQVc7Q0FDekIsQ0FBQztBQUVGLEtBQUssTUFBTSxDQUFDLEdBQUcsRUFBRSxLQUFLLENBQUMsSUFBSSxNQUFNLENBQUMsT0FBTyxDQUFDLElBQUksQ0FBQyxFQUFFLENBQUM7SUFDaEQsR0FBRyxDQUFDLElBQUksQ0FBQyxFQUFFLENBQUMsR0FBRyxDQUFDLENBQUMsR0FBRyxDQUFDLEdBQUcsRUFBRSxLQUFLLENBQUMsQ0FBQztBQUNuQyxDQUFDIiwic291cmNlc0NvbnRlbnQiOlsiIyEvdXNyL2Jpbi9lbnYgbm9kZVxuaW1wb3J0ICogYXMgY2RrIGZyb20gJ2F3cy1jZGstbGliJztcbmltcG9ydCAqIGFzIG9zIGZyb20gJ29zJztcbmltcG9ydCAqIGFzIHBhdGggZnJvbSAncGF0aCc7XG5pbXBvcnQgeyBMYW1iZGFTdGFjayB9IGZyb20gJy4uL2xpYi9zdGFja3MvbGFtYmRhLXN0YWNrLmpzJztcbmltcG9ydCB7IEZyb250ZW5kU3RhY2sgfSBmcm9tICcuLi9saWIvc3RhY2tzL2Zyb250ZW5kLXN0YWNrLmpzJztcblxuY29uc3QgYXBwID0gbmV3IGNkay5BcHAoKTtcblxuLy8gUmVzb2x2ZSBlbnZpcm9ubWVudCBmcm9tIENESyBjb250ZXh0LCBvciBmYWxsIGJhY2sgdG8gXCJwcmV2aWV3LTx3aG9hbWk+XCJcbmNvbnN0IGVudmlyb25tZW50OiBzdHJpbmcgPVxuICAoYXBwLm5vZGUudHJ5R2V0Q29udGV4dCgnZW52aXJvbm1lbnQnKSBhcyBzdHJpbmcgfCB1bmRlZmluZWQpID8/XG4gIGBwcmV2aWV3LSR7b3MudXNlckluZm8oKS51c2VybmFtZX1gO1xuXG5jb25zdCBlbnYgPSB7XG4gIGFjY291bnQ6IHByb2Nlc3MuZW52LkNES19ERUZBVUxUX0FDQ09VTlQsXG4gIHJlZ2lvbjogcHJvY2Vzcy5lbnYuQ0RLX0RFRkFVTFRfUkVHSU9OID8/ICd1cy1lYXN0LTEnLFxufTtcblxuLy8gLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLVxuLy8gMS4gTGFtYmRhICsgQVBJIEdhdGV3YXkgc3RhY2tcbi8vIC0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS1cbmNvbnN0IGxhbWJkYVN0YWNrID0gbmV3IExhbWJkYVN0YWNrKGFwcCwgYExhbWJkYVN0YWNrLSR7ZW52aXJvbm1lbnR9YCwge1xuICBlbnZpcm9ubWVudCxcbiAgZW52LFxufSk7XG5cbi8vIC0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS1cbi8vIDIuIEZyb250ZW5kIHN0YWNrIChTMyArIENsb3VkRnJvbnQgKyAvYXBpLyogcHJveHkgdG8gQVBJIEdhdGV3YXkpXG4vLyAgICBEZXBlbmRzIG9uIExhbWJkYVN0YWNrIGZvciB0aGUgQVBJIEdhdGV3YXkgZG9tYWluXG4vLyAtLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tXG5jb25zdCBidWlsZE91dHB1dFBhdGggPSBwYXRoLnJlc29sdmUoX19kaXJuYW1lLCAnLi4nLCAnLi4nLCAnZGlzdCcpO1xuXG5jb25zdCBmcm9udGVuZFN0YWNrID0gbmV3IEZyb250ZW5kU3RhY2soYXBwLCBgRnJvbnRlbmRTdGFjay0ke2Vudmlyb25tZW50fWAsIHtcbiAgZW52aXJvbm1lbnQsXG4gIGJ1aWxkT3V0cHV0UGF0aCxcbiAgYXBpR2F0ZXdheURvbWFpbjogbGFtYmRhU3RhY2suYXBpR2F0ZXdheURvbWFpbixcbiAgZW52LFxufSk7XG5cbi8vIEZyb250ZW5kU3RhY2sgbXVzdCBiZSBkZXBsb3llZCBhZnRlciBMYW1iZGFTdGFja1xuZnJvbnRlbmRTdGFjay5hZGREZXBlbmRlbmN5KGxhbWJkYVN0YWNrKTtcblxuLy8gLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLVxuLy8gMy4gU2hhcmVkIHRhZ3MgZm9yIGFsbCBzdGFja3Ncbi8vIC0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS1cbmNvbnN0IHRhZ3M6IFJlY29yZDxzdHJpbmcsIHN0cmluZz4gPSB7XG4gIFByb2plY3Q6ICdzeW50aGV0aWMtc3VwYWJhc2UtYXBwJyxcbiAgTWFuYWdlZEJ5OiAnQ0RLJyxcbiAgRW52aXJvbm1lbnQ6IGVudmlyb25tZW50LFxufTtcblxuZm9yIChjb25zdCBba2V5LCB2YWx1ZV0gb2YgT2JqZWN0LmVudHJpZXModGFncykpIHtcbiAgY2RrLlRhZ3Mub2YoYXBwKS5hZGQoa2V5LCB2YWx1ZSk7XG59XG4iXX0=