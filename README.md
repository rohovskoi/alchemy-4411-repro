# alchemy #4411 repro: `Service not found` at plan on main, clean on 2.0.0-beta.88

No AWS account, bucket or credentials are needed: the failure is a missing Effect
service, raised before any AWS call. Nothing is deployed; state is `localState()`.

## Layout

- `shared/alchemy.run.ts`: one stack, one `AWS.S3.Bucket`. `REPRO_VARIANT` picks how the
  Bucket provider gets its AWS services (copied into both projects).
- `beta88/`: `alchemy@2.0.0-beta.88`, `@alchemy.run/aws@2.0.0-beta.88`, `effect@4.2.1`.
- `main/`: `https://pkg.alchemy.run/{alchemy,@alchemy.run/aws}/65c745a` (main HEAD), same effect.
  Needs `blockExoticSubdeps: false` (pnpm-workspace.yaml) for the URL sub-dependencies.

## Commands

```sh
cd beta88 && pnpm i   # then the same in main/
for v in plain scoped scoped-aws-state-like scoped-merge; do
  REPRO_VARIANT=$v REPRO_BUCKET_NAME=<any-bucket-name> \
    ./node_modules/.bin/alchemy plan --stage repro --no-input
done
```

## Variants

| variant | providers | state |
| --- | --- | --- |
| plain | `AWS.providers()` | `localState()` |
| scoped | `S3.BucketProvider().pipe(Layer.provide(AwsClient))` | `localState()` |
| scoped-aws-state-like | same as scoped | `localState().pipe(Layer.provideMerge(AwsClient))`, which is what `AWS.state()` does (`StateStore/DynamoDBState.ts:284`, `State.ts:237`: `Layer.provideMerge(stateEnvironment())`) |
| scoped-merge | `S3.BucketProvider().pipe(Layer.provideMerge(AwsClient))` | `localState()` |

`AwsClient` = `Credentials.fromEnvironment`, `Region.fromEnvironment`, `Endpoint.fromEnvironment`
over `Environment.Default` and `AwsAuth`.

## Results

"creds" = reached AWS credential resolution, i.e. got past the service lookup
(`error: Failed to resolve AWS credentials from profile 'default': AWS SSO profile '<sso-profile>' was not found ...`
on a machine without a configured profile; with credentials the plan proceeds).

| variant | 2.0.0-beta.88 | main 65c745a |
| --- | --- | --- |
| plain | creds | creds |
| scoped | `Service not found: AWS::Environment` | `Service not found: AWS::Environment` |
| scoped-aws-state-like | **creds** | **`Service not found: AWS::Environment`** |
| scoped-merge | creds | creds |

Stack on main (scoped-aws-state-like): `alchemy/src/Auth/Demand.ts:108` <-
`Plan.ts:2263` (plan.diff.resource) <- `Plan.ts:1684` <- `Plan.ts:2828` (plan.make) <-
`Alchemist/Operations.ts:284`. With an existing state row the same gap surfaces in
`Bucket.diff` as `Service not found: AWS::Credentials` (the #4411 trace); with no row it
surfaces in `Bucket.read` (adoption probe, `Plan.ts:1798`) as `AWS::Environment`.

## Cause

a6140a0357 "perf(alchemy): start state store init while providers build (#4184)",
after v2.0.0-beta.88. `Stack.build` now wraps the state layer in `startedEarly`
(`alchemy/src/Stack.ts:307-316`), which is `Layer.effect(State, ...).pipe(Layer.provide(state))`.
`Layer.provide` keeps only `State`, so the AWS services that `AWS.state()` used to
`provideMerge` into the stack context are gone. `alchemy plan` and `deploy` set
`StartStateEarly` (`Alchemist/Operations.ts:285`, `Deploy.ts:67`). Provider lifecycle
calls run in the plan context (`Plan.ts:955`, `Plan.ts:1800`), so a provider whose
`DiffReq`/`ReadReq` was satisfied only by the state layer now misses them.
