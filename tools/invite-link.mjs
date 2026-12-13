// Prints an invite link for napfold.com that opens the homepage with the sketch reader already unlocked.
//
//   PowerShell:  $env:NAPFOLD_CODE = "<the access code>"; node tools/invite-link.mjs; Remove-Item Env:NAPFOLD_CODE
//
// The code is read from the environment and sent once to the reader's /unlock route, which hands back the same
// signed 30-day pass the app gets when someone types the code. The link carries that pass (after the #, so it never
// reaches a server log), never the code. Anyone with the link can use the reader until it runs out, within the
// reader's daily limits. To cut every link off early, change the TOKEN_KEY secret on the reader Worker.
const code = process.env.NAPFOLD_CODE;
if (!code) {
  console.error("Set NAPFOLD_CODE first (see the top of this file).");
  process.exit(1);
}
const r = await fetch("https://api.napfold.com/unlock", {
  method: "POST",
  headers: { "content-type": "application/json", origin: "https://napfold.com" },
  body: JSON.stringify({ code }),
});
const d = await r.json().catch(() => ({}));
if (!r.ok) {
  console.error("Unlock refused:", d.error?.message || r.status);
  process.exit(1);
}
console.log(`https://napfold.com/#invite=${d.token}`);
console.log(`Works until ${new Date(d.exp).toDateString()}.`);
