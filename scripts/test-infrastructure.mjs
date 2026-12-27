import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { reportCounts } from './test-run.mjs';
import { areas, discoverTests, selectTests } from './test-areas.mjs';

const diagnosticPaths = [];
const root = mkdtempSync(join(tmpdir(), 'tournament-test-infra-'));
try {
  mkdirSync(join(root, 'tests/nested'), {recursive: true});
  for (const file of ['tests/eventControl.test.ts', 'tests/workspaceRecovery.test.ts', 'tests/nested/swissRoundCard.test.tsx', 'tests/unclassifiedExample.test.ts', 'tests/helper.ts'])
    writeFileSync(join(root, file), '');
  const files = discoverTests(root);
  assert.equal(files.length, 4);
  assert.deepEqual(selectTests(files, ['events','online','storage']), ['tests/eventControl.test.ts','tests/workspaceRecovery.test.ts']);
  assert.deepEqual(selectTests(files, ['rules','presentation']), ['tests/nested/swissRoundCard.test.tsx']);
  assert.deepEqual(selectTests(files, ['unclassified']), ['tests/unclassifiedExample.test.ts']);
  assert.throws(() => selectTests(files, ['invalid']), /Unknown area/);

  assert.deepEqual(reportCounts({numTotalTests: 6, numPassedTests: 3, numFailedTests: 1, testResults: [{},{}], success: false}),
    {total: 6, passed: 3, failed: 1, skipped: 2, files: 2});
  assert.throws(() => reportCounts({success:true}), /Incomplete/);
  const check = (args, expected) => {
    const run = spawnSync(process.execPath, ['scripts/test-run.mjs', ...args], {encoding:'utf8'});
    assert.equal(run.status, expected, run.stderr + run.stdout);
    return run;
  };
  const path = result => {
    const value = result.stdout.match(/\| (test-reports\/infra-[a-zA-Z0-9-]+)\r?\n/)?.[1];
    if (value) diagnosticPaths.push(value);
    return value;
  };
  const success = check(['step','infra-pass',process.execPath,'-e','console.log("complete");console.warn("warning: probe")'],0);
  assert.match(success.stdout, /PASS exit=0/);
  assert.match(success.stdout, /warning: probe/);
  assert.match(readFileSync(join(path(success),'output.log'),'utf8'), /complete/);
  const failure = check(['step','infra-fail',process.execPath,'-e','console.log("[scenario] probe");console.error("expected diagnostic");process.exit(7)'],7);
  assert.match(failure.stderr, /expected diagnostic/);
  assert.match(failure.stderr, /\[scenario\] probe/);
  assert.ok(existsSync(join(path(failure),'output.log')));
  assert.notEqual(path(success),path(failure));
  check(['unit','--area=unknown'],1);

  // Exercise the same runner with a controlled JSON-producing child. Keep the
  // actual Vitest invocation in the full unit and SQL fixture runs.
  const fake = `import {writeFileSync} from "node:fs";
  const path=process.argv.find(a=>a.startsWith("--outputFile.json=")).split("=")[1];
  const report={numTotalTests:6,numPassedTests:3,numFailedTests:1,testResults:[{name:"tests/example.test.ts",assertionResults:[{status:"failed",fullName:"example",failureMessages:["expected failure"]}]}],success:false};
  writeFileSync(path,JSON.stringify(report));`;
  const run = spawnSync(process.execPath, ['--input-type=module','-e',
    'import {runLogged} from "./scripts/test-run.mjs";process.exitCode=runLogged("infra-json",process.execPath,["--input-type=module","-e",process.argv[1],"--"],true)',fake],
    {encoding:'utf8'});
  assert.equal(run.status,1,run.stderr+run.stdout);
  assert.match(run.stdout,/total=6 executed=4 passed=3 failed=1 skipped=2/);
  assert.match(run.stderr,/example.test.ts :: example/);
  assert.match(run.stderr,/expected failure/);
  assert.ok(existsSync(join(path(run),'vitest.json')));
  const missing = spawnSync(process.execPath, ['--input-type=module','-e',
    'import {runLogged} from "./scripts/test-run.mjs";process.exitCode=runLogged("infra-missing",process.execPath,["-e","process.exit(0)","--"],true)'],
    {encoding:'utf8'});
  assert.equal(missing.status,1,missing.stderr+missing.stdout);
  assert.match(missing.stderr,/Missing Vitest JSON report/);
  path(missing);
  const actual = discoverTests(process.cwd());
  const unclassified = selectTests(actual,['unclassified']);
  console.log(`Test infrastructure passed: area union and fallback, report counts, logs, warnings, failures and missing reports. ${actual.length} test files, ${unclassified.length} unclassified, ${Object.keys(areas).length} areas.`);
  if (unclassified.length) console.log('Unclassified (still included in full regression): ' + unclassified.join(', '));
} finally {
  rmSync(root,{recursive:true,force:true});
  for (const dir of new Set(diagnosticPaths)) rmSync(dir,{recursive:true,force:true});
}
