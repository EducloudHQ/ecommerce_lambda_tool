#!/usr/bin/env node
import * as cdk from "aws-cdk-lib";
import { EcommerceApiStack } from "../lib/ecommerce_api-stack";

const app = new cdk.App();
new EcommerceApiStack(app, "EcommerceApiStack", {
  env: {
    account: process.env.CDK_DEFAULT_ACCOUNT,
    region: process.env.CDK_DEFAULT_REGION,
  },
});
