// A provider challenge is an unavailable live diagnostic, never proof that
// Cupitor played successfully. Keep ordinary assertions and app errors fatal.
function botChallenge(frames = []) {
  return frames.some(frame => frame.playability?.status === 'LOGIN_REQUIRED' &&
    /not a bot|inte är en bot/i.test(frame.playability.reason || ''));
}

export function classifyYoutubePlayback(result) {
  if (result.status === 'passed') return 'passed';
  const noContentPlayed = !result.samples?.some(sample =>
    sample.state === 1 && Number.isFinite(sample.time) && sample.time > 0);
  return result.failureKind === 'no-playback' && result.run?.done === true &&
    !result.run.error && !result.pageErrors?.length && result.samples?.length > 0 && noContentPlayed &&
    botChallenge(result.frames) && botChallenge(result.providerControl?.frames)
    ? 'blocked' : 'failed';
}

export function youtubeDiagnosticExitCode(playlists) {
  if (!playlists.length || playlists.some(result => !['passed', 'blocked'].includes(result.status))) return 1;
  if (playlists.some(result => result.status === 'blocked')) return 78;
  return playlists.every(result => result.status === 'passed') ? 0 : 1;
}
