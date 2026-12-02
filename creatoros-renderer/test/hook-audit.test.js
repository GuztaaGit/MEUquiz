"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {scoreHook,candidates}=require("../../creatoros/hook-audit.js");
test("hook audit scores all three layers and returns bounded feedback",()=>{
 const a=scoreHook("Pare: 3 erros que mudam tudo","Mostrar três objetos e destacar um com close-up","3 erros que mudam tudo");
 assert.equal(a.score,100);assert.equal(a.checks.visualReady,true);assert.equal(a.checks.textLayer,true);
 const weak=scoreHook("Hoje eu vou falar sobre isso","", "isso");
 assert.ok(weak.score>=0&&weak.score<=100);assert.ok(weak.feedback.length>0);
});
test("hook lab returns varied labeled options with a short silent-view text layer",()=>{
 const rows=candidates("economizar energia","O erro na conta de luz");
 assert.equal(rows.length,9);assert.ok(new Set(rows.map(x=>x.archetype)).size>=8);
 for(const row of rows){assert.ok(row.verbal.length>0);assert.ok(row.audit.score>=0&&row.audit.score<=100);assert.ok(row.audit.checks.textLayer);}
});
