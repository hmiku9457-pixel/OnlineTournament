import { spawnSync } from 'node:child_process';
import { closeSync, existsSync, mkdirSync, mkdtempSync, openSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { performance } from 'node:perf_hooks';
import { areas, discoverTests, selectTests } from './test-areas.mjs';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const reportRoot = join(root, 'test-reports');
const stripAnsi = value => String(value).replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, '');
const short = (value, limit = 220) => stripAnsi(value).slice(0, limit);
const seconds = ms => (ms / 1000).toFixed(2) + 's';

export function reportCounts(report) {
  const {numTotalTests: total, numPassedTests: passed, numFailedTests: failed, testResults} = report;
  if (![total, passed, failed].every(n => Number.isSafeInteger(n) && n >= 0)
      || passed + failed > total || !Array.isArray(testResults) || typeof report.success !== 'boolean')
    throw Error('Incomplete Vitest JSON report.');
  return {total, passed, failed, skipped: total - passed - failed, files: testResults.length};
}

function logLines(file) {
  return stripAnsi(readFileSync(file, 'utf8')).split(/\r?\n/).filter(line => line.trim());
}

export function runLogged(label, command, args, isUnit = false) {
  // A separate directory per invocation prevents parallel or nested runs from
  // overwriting each other's diagnostics. No shell/eval or inherited output cap.
  mkdirSync(reportRoot, {recursive: true});
  const dir = mkdtempSync(join(reportRoot, label + '-'));
  const log = join(dir, 'output.log');
  const json = join(dir, 'vitest.json');
  const display = relative(root, dir);
  console.log('[test] ' + label + ' started (' + display + ')');
  const fd = openSync(log, 'w');
  const start = performance.now();
  let child;
  try {
    child = spawnSync(command, isUnit ? [...args, '--reporter=default', '--reporter=json', '--outputFile.json=' + json] : args,
      {cwd: root, stdio: ['ignore', fd, fd], env: {...process.env, FORCE_COLOR: '0'}});
  } finally { closeSync(fd); }
  const elapsed = seconds(performance.now() - start);
  let code = child.status ?? 1;
  let report, counts;
  if (isUnit) {
    try {
      if (!existsSync(json)) throw Error('Missing Vitest JSON report.');
      report = JSON.parse(readFileSync(json, 'utf8'));
      counts = reportCounts(report);
      if (!report.success || counts.failed > 0) code ||= 1;
      if (code === 0 && counts.passed + counts.failed === 0) throw Error('No tests executed (empty or all skipped).');
    } catch (error) {
      console.error('[report] ' + short(error.message));
      code ||= 1;
    }
  }
  const lines = logLines(log);
  const bytes = statSync(log).size;
  const status = code === 0 ? 'PASS' : 'FAIL';
  const suffix = counts ? ` | files=${counts.files} total=${counts.total} executed=${counts.passed + counts.failed} passed=${counts.passed} failed=${counts.failed} skipped=${counts.skipped}` : '';
  console.log(`[test] ${label} ${status} exit=${code} duration=${elapsed}${suffix} | raw=${bytes} bytes | ${display}`);
  const warnings = [...new Set(lines.filter(line => /\bwarn(?:ing)?s?\b|\bdeprecated\b|\bdeprecation\b|\bUnhandled\b|\bstderr\s*\|/i.test(line)))];
  if (warnings.length) {
    console.log('[warnings] ' + warnings.length + ' distinct matching log lines');
    for (const line of warnings.slice(0, 5)) console.log(short(line));
  }
  if (child.error) console.error('[spawn] ' + short(child.error.message));
  if (child.signal) console.error('[signal] ' + child.signal);
  if (code !== 0) {
    if (report) {
      const failed = report.testResults.flatMap(file =>
        (file.assertionResults ?? []).filter(test => test.status === 'failed').map(test =>
          [relative(root, file.name), test.fullName ?? test.title, test.failureMessages?.[0]]));
      for (const [file, name, message] of failed.slice(0, 8))
        console.error(short(file + ' :: ' + name, 400) + '\n' + short(message ?? '', 650));
      if (failed.length > 8) console.error(`... ${failed.length - 8} more failures in vitest.json`);
    }
    const lastScenario = lines.filter(line => line.startsWith('[scenario]')).at(-1);
    if (lastScenario) console.error(short(lastScenario));
    console.error('[failure tail; full output in ' + display + '/output.log]');
    for (const line of lines.slice(-35)) console.error(short(line, 350));
  } else if (!isUnit) {
    // Surface database/replay metrics and scenario success lines, not setup noise.
    const evidence = lines.filter(line => /\bpassed\b|^Replayed |^\[test\].* PASS |^EP2 passed|^Read load:/i.test(line));
    for (const line of evidence.slice(-12)) console.log(short(line, 300));
  }
  return code;
}

function main(argv) {
  const [mode, ...rest] = argv;
  if (mode === 'areas') {
    const files = discoverTests(root);
    for (const name of [...Object.keys(areas), 'unclassified']) {
      if (rest.length && !rest.includes(name)) continue;
      const selected = selectTests(files, [name]);
      console.log(name + ': ' + selected.length + ' files');
      if (rest.length) for (const file of selected) console.log('  ' + file);
    }
    if (rest.length) selectTests(files, rest);
    else console.log('All discovered files: ' + files.length + ' (area counts overlap)');
    return 0;
  }
  if (mode === 'unit') {
    const selection = rest.filter(arg => arg.startsWith('--area=')).flatMap(arg => arg.slice(7).split(','));
    const filters = rest.filter(arg => !arg.startsWith('--area='));
    if (filters.some(arg => /^--(?:reporters?|outputFile|watch|no-run|passWithNoTests)(?:[.=]|$)/.test(arg)))
      throw Error('Use npm run test:raw for custom reporters, watch or special Vitest flags.');
    const files = selection.length ? selectTests(discoverTests(root), selection) : [];
    if (selection.length && !files.length) throw Error('No test files in selected area.');
    if (selection.length && filters.some(arg => arg.startsWith('tests/') || arg.startsWith('./tests/')))
      throw Error('Choose an area or file paths. Combine an area with -t for test names.');
    const fileLabel = filters.length === 1 && /^tests\/[a-zA-Z0-9]+\.test\.tsx?$/.test(filters[0])
      ? '-' + filters[0].split('/').at(-1).split('.')[0].toLowerCase() : '';
    const label = selection.length ? 'unit-' + selection.join('-') : 'unit' + fileLabel;
    return runLogged(label, process.execPath, [join(root,'node_modules/vitest/vitest.mjs'), 'run', ...files, ...filters], true);
  }
  if (mode === 'step') {
    const [label, command, ...args] = rest;
    if (!/^[a-z0-9][a-z0-9-]*$/.test(label ?? '') || !command) throw Error('Expected step LABEL COMMAND [ARGS].');
    return runLogged(label, command, args);
  }
  throw Error('Expected unit, areas or step.');
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  try { process.exitCode = main(process.argv.slice(2)); }
  catch (error) { console.error('[test] ' + error.message); process.exitCode = 1; }
}
