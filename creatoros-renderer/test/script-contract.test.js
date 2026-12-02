const test=require("node:test");
const assert=require("node:assert/strict");
const {normalizeScript}=require("../script-contract");

test("normalizes a structured storyboard into renderer scenes",()=>{
 const out=normalizeScript({title:"Demo",scenes:[
  {narration:"Abertura",image_prompt:"Visual de abertura",on_screen_text:"Começo"},
  {narration:"Fechamento",visual:"Cena final",caption:"Fim"}
 ]});
 assert.equal(out.title,"Demo");
 assert.equal(out.scenes.length,2);
 assert.equal(out.scenes[0].visual,"Visual de abertura");
 assert.equal(out.scenes[0].caption,"Começo");
 assert.equal(out.scenes[1].caption,"Fim");
});

test("rejects too few scenes",()=>{
 assert.throws(()=>normalizeScript({scenes:[{narration:"x",visual:"y"}]}),/2-12 scenes/);
});

test("rejects incomplete scenes",()=>{
 assert.throws(()=>normalizeScript({scenes:[{narration:"x",visual:"y"},{narration:"",visual:"z"}]}),/invalid scenes/);
});

test("caps scene text fields",()=>{
 const long="x".repeat(5000);
 const out=normalizeScript({scenes:[{narration:long,visual:long},{narration:"second",visual:"second"}]});
 assert.equal(out.scenes[0].narration.length,3000);
 assert.equal(out.scenes[0].visual.length,4000);
});
