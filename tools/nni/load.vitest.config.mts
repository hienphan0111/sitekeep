import {fileURLToPath} from "node:url";
import {defineConfig} from "vitest/config";

const repo=(path:string)=>fileURLToPath(new URL("../../"+path,import.meta.url));

// Opt-in only. Resolve workspace source directly so there is no server or package build step.
export default defineConfig({
  root:repo(""),envDir:false,
  resolve:{alias:{
    "@sitekeep/shared":repo("packages/shared/src/index.ts"),
    "@sitekeep/cde-tools":repo("packages/cde-tools/src/index.ts"),
  }},
  test:{
    include:["tools/nni/load-smoke.test.ts"],
    setupFiles:["apps/server/test/setup-sdk.ts"],
    reporters:["verbose"],silent:false,cache:false,fileParallelism:false,
    env:{DATABASE_URL:"memory://",CDE_STORAGE:"local",SITEKEEP_MODULES:"",CDE_DEFAULT_LANGUAGE:"vi"},
    testTimeout:90_000,hookTimeout:60_000,
  },
});
