import * as AWS from "@alchemy.run/aws";
import { AwsAuth } from "@alchemy.run/aws/AuthProvider";
import * as AwsCredentials from "@alchemy.run/aws/Credentials";
import * as AwsEndpoint from "@alchemy.run/aws/Endpoint";
import * as AwsEnvironment from "@alchemy.run/aws/Environment";
import * as AwsRegion from "@alchemy.run/aws/Region";
import * as Alchemy from "alchemy";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

const AwsClient = Layer.mergeAll(
  AwsCredentials.fromEnvironment,
  AwsRegion.fromEnvironment,
  AwsEndpoint.fromEnvironment,
).pipe(Layer.provideMerge(AwsEnvironment.Default), Layer.provideMerge(AwsAuth));

const variant = process.env.REPRO_VARIANT ?? "plain";

const providers =
  variant === "plain"
    ? AWS.providers()
    : variant === "scoped-merge"
      ? AWS.S3.BucketProvider().pipe(Layer.provideMerge(AwsClient))
      : AWS.S3.BucketProvider().pipe(Layer.provide(AwsClient));

const state =
  variant === "scoped-aws-state-like"
    ? Alchemy.localState().pipe(Layer.provideMerge(AwsClient))
    : Alchemy.localState();

export default Alchemy.Stack(
  "alchemy-4411-repro",
  { providers, state },
  Effect.gen(function* () {
    const bucket = yield* AWS.S3.Bucket("ReproBucket", {
      bucketName: process.env.REPRO_BUCKET_NAME,
    });
    return { bucketName: bucket.bucketName };
  }),
);
