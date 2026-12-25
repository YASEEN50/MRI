/**
 * Pre-hydration guard against the frozen-page failure seen in Pi
 * Browser after a fresh deployment (2026-12-25): a long-lived
 * session holds stale HTML referencing deleted /_next/static/
 * chunks, React never hydrates, the SSR page renders with zeroed
 * counters and every tap is dead — only Pi Browser back works.
 *
 * The React ChunkErrorRecovery component cannot fix that case: its
 * useEffect never runs when hydration itself fails. This plain
 * inline script is injected in <head> before any chunk loads, so
 * it catches failed chunk script loads (capture phase — script
 * errors do not bubble) and chunk-load rejections, then performs
 * ONE cache-busting reload under a shared cooldown + attempt cap.
 *
 * Designed by Google Gemini, corrected here: only /_next/static/
 * .js failures count (not Pi SDK, fonts or CSS), generic
 * "Failed to fetch" is not treated as a chunk error, the watchdog
 * and bfcache paths require an actual failure signal (never a
 * mere slow network), and all sessionStorage access is guarded.
 */

export const CHUNK_RECOVERY_ATTEMPTS_KEY = 'mri-chunk-recovery-attempts'
export const CHUNK_RECOVERY_MAX_ATTEMPTS = 3

export interface GuardRecoveryState {
  lastRecoveryAt: number | null
  attempts: number
}

/** Pure decision shared by the inline guard and unit tests. */
export function shouldGuardRecover(
  state: GuardRecoveryState,
  now: number,
  cooldownMs = 60_000,
  maxAttempts = CHUNK_RECOVERY_MAX_ATTEMPTS,
): boolean {
  if (state.attempts >= maxAttempts) return false
  if (state.lastRecoveryAt !== null && now - state.lastRecoveryAt < cooldownMs) {
    return false
  }
  return true
}

export const HYDRATION_GUARD_SCRIPT = `(function(){try{
var K='mri-chunk-recovery-at',A='${CHUNK_RECOVERY_ATTEMPTS_KEY}',CD=60000,MAX=${CHUNK_RECOVERY_MAX_ATTEMPTS},failed=false,done=false;
function get(k){try{return sessionStorage.getItem(k)}catch(e){return null}}
function set(k,v){try{sessionStorage.setItem(k,v)}catch(e){}}
function recover(){
  if(done)return;
  var now=Date.now(),last=parseInt(get(K)||'0',10),att=parseInt(get(A)||'0',10);
  if(last&&now-last<CD)return;
  if(att>=MAX)return;
  done=true;set(K,String(now));set(A,String(att+1));
  try{var u=new URL(window.location.href);u.searchParams.set('_mri_recover',String(now));window.location.replace(u.toString())}
  catch(e){window.location.reload()}
}
function isChunk(m){return /ChunkLoadError|Loading chunk|Failed to load chunk|error loading dynamically imported module|Importing a module script failed|Failed to fetch dynamically imported module/.test(m||'')}
window.addEventListener('error',function(e){
  var t=e&&e.target,src=t&&(t.src||t.href);
  if(src&&src.indexOf('/_next/static/')!==-1&&/\\.js(\\?|$)/.test(src)){failed=true;recover();return}
  if(isChunk(e&&e.message)){failed=true;recover()}
},true);
window.addEventListener('unhandledrejection',function(e){
  var r=e&&e.reason;
  if(isChunk(r&&r.message?r.message:String(r||''))){failed=true;recover()}
});
function arm(){setTimeout(function(){if(failed&&!window.__MRI_HYDRATED__)recover()},8000)}
if(document.readyState==='loading'){document.addEventListener('DOMContentLoaded',arm)}else{arm()}
window.addEventListener('pageshow',function(e){
  if(e&&e.persisted&&failed&&!window.__MRI_HYDRATED__)setTimeout(recover,1500);
});
}catch(e){}})();`
