// Shared by the blog pages: "Open Napfold" goes to the app (straight to "start your project" for invited visitors),
// and the follow-the-project form signs up through the reader Worker.
(function () {
  var local = location.pathname.indexOf("/napfold/") >= 0;          // the dev server serves the landing at /napfold/
  var app = local ? "/" : "/app/";
  var pass = null;
  try { pass = JSON.parse(localStorage.getItem("fpl-pass") || "null"); } catch (e) {}
  if (pass && pass.exp > Date.now()) app += "?start=new";
  document.querySelectorAll("a.open-app").forEach(function (a) { a.href = app; });
  var f = document.getElementById("signup");
  if (!f) return;
  var note = document.getElementById("signup-note");
  f.addEventListener("submit", function (e) {
    e.preventDefault();
    var email = f.email.value.trim(), btn = f.querySelector("button");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) { note.className = "signnote err"; note.textContent = "That email does not look right."; return; }
    btn.disabled = true; note.className = "signnote"; note.textContent = "Adding you...";
    fetch("https://api.napfold.com/subscribe", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: email, from: "blog" }) })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (d) { if (!r.ok) throw new Error((d.error && d.error.message) || "Something went wrong."); }); })
      .then(function () { note.className = "signnote ok"; note.textContent = "You're on the list. Thanks for following along."; f.email.value = ""; })
      .catch(function (err) { note.className = "signnote err"; note.textContent = err.message + " You can also email RandoTechNerd@gmail.com."; })
      .then(function () { btn.disabled = false; });
  });
})();
