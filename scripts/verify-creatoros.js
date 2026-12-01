const fs = require("node:fs");
const vm = require("node:vm");

const html = fs.readFileSync("creatoros/index.html", "utf8");
const matches = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
if (matches.length !== 1) {
  throw new Error("CreatorOS must contain exactly one inline application script.");
}
new vm.Script(matches[0][1], { filename: "creatoros/index.html:inline-script" });
for (const required of ["sendProduction", "sendToProduction", "ROTEIRO PARA PRODUÇÃO VERTICAL 9:16", "Salvar no pipeline · Revisão"]) {
  if (!html.includes(required)) throw new Error(`CreatorOS pipeline handoff missing: ${required}`);
}
console.log("CreatorOS inline JavaScript syntax and pipeline handoff: OK");
