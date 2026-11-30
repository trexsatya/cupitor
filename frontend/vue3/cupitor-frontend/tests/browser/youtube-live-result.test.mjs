import test from 'node:test';
import assert from 'node:assert/strict';
import {classifyYoutubePlayback, youtubeDiagnosticExitCode} from './youtube-live-result.mjs';

const challenge = [{playability: {status: 'LOGIN_REQUIRED',
  reason: 'Logga in för att bekräfta att du inte är en bot'}}];
const blocked = () => ({status: 'failed', failureKind: 'no-playback', run: {done: true},
  pageErrors: [], samples: [{state: -1, time: 0}, {state: 3, time: 0}],
  frames: challenge, providerControl: {frames: challenge}});

test('the observed bot challenge in both app and direct control is blocked', () => {
  assert.equal(classifyYoutubePlayback(blocked()), 'blocked');
});

test('app-only failures remain fatal when the direct control is playable', () => {
  const result = blocked();
  result.providerControl.frames = [{playability: {status: 'OK'}}];
  assert.equal(classifyYoutubePlayback(result), 'failed');
});

test('an app error, unfinished run, partial playback or different assertion stays fatal', () => {
  for (const change of [
    {pageErrors: ['TypeError: broken application']},
    {run: {done: false}},
    {run: {done: true, error: 'broken application'}},
    {samples: [{state: 1, time: 2411}]},
    {samples: []},
    {failureKind: 'test-error'},
  ]) assert.equal(classifyYoutubePlayback({...blocked(), ...change}), 'failed');
});

test('generic network failures, embedding restrictions and private videos stay fatal', () => {
  for (const playability of [
    {status: 'OK'}, {status: 'ERROR', reason: 'Embedding disabled'},
    {status: 'LOGIN_REQUIRED', reason: 'Private video'},
  ]) assert.equal(classifyYoutubePlayback({...blocked(), frames: [{playability}]}), 'failed');
  assert.equal(classifyYoutubePlayback({...blocked(), frames: []}), 'failed');
});

test('outcomes never turn a failed or unexecuted test into a passing diagnostic', () => {
  assert.equal(youtubeDiagnosticExitCode([{status: 'passed'}]), 0);
  assert.equal(youtubeDiagnosticExitCode([{status: 'blocked'}]), 78);
  assert.equal(youtubeDiagnosticExitCode([{status: 'passed'}, {status: 'blocked'}]), 78);
  assert.equal(youtubeDiagnosticExitCode([{status: 'blocked'}, {status: 'failed'}]), 1);
  assert.equal(youtubeDiagnosticExitCode([]), 1);
  assert.equal(youtubeDiagnosticExitCode([{status: 'unknown'}]), 1);
  assert.equal(youtubeDiagnosticExitCode([{status: 'blocked'}, {status: 'unknown'}]), 1);
});
