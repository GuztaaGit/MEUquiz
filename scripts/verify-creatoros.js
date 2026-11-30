const fs = require("node:fs");
const vm = require("node:vm");

const html = fs.readFileSync("creatoros/index.html", "utf8");
const matches = [...html.matchAll(/<script>([\\s\\S]*?)<\\/script>/g)];
if (matches.length !== 1) {
  throw new Error("CreatorOS must contain exactly one inline application script.");
}
new vm.Script(matches[0][1], { filename: "creatoros/index.html:inline-script" });
console.log("CreatorOS inline JavaScript syntax: OK");
