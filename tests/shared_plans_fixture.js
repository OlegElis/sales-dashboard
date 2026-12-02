'use strict';
const assert=require('node:assert/strict');
const Store=require('../pulse-plan-store');

// Both writable sheets on this stand already have the dated-copy marker.
function sharedBook(f){
  const writable=[Store.SALES,Store.PAY],titles=[...f.pub.keys()],history=[];
  const id=title=>titles.indexOf(title)+1;
  let tags=new Map(writable.map((title,i)=>[title,[{metadataKey:Store.MARK,metadataValue:title,metadataId:1800000000+i*100000000,location:{sheetId:id(title)}}]]));
  const values=row=>row.values.map(c=>Object.values(c.userEnteredValue)[0]);
  async function serve(req,res,u){
    const send=(code,data)=>{res.writeHead(code,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify(data));};
    const role=(req.headers.authorization||'').replace('Bearer fixture-access-','');
    if(!['owner','reader'].includes(role))return send(403,{});
    if(req.method==='GET'){
      if(u.pathname.endsWith('/values:batchGet')){
        const response=await f.request({method:'GET',url:'https://sheets.googleapis.com'+u.pathname.slice('/demo-sheets'.length)+u.search});
        return send(200,response.data);
      }
      return send(200,{sheets:titles.map((title,index)=>({properties:{sheetId:id(title),title,index},developerMetadata:tags.get(title)||[]}))});
    }
    if(req.method!=='POST'||!u.pathname.endsWith(':batchUpdate')||role!=='owner')return send(403,{});
    const chunks=[];for await(const chunk of req)chunks.push(chunk);
    const grids=new Map(writable.map(t=>[t,structuredClone(f.pub.get(t))])),nextTags=structuredClone(tags),changed=new Set();
    for(const request of JSON.parse(Buffer.concat(chunks)).requests){
      const op=Object.keys(request)[0],body=request[op];
      const title=titles[(body.start?.sheetId||body.sheetId||body.developerMetadata?.location?.sheetId)-1];
      assert.ok(grids.has(title));changed.add(title);
      if(op==='createDeveloperMetadata'){
        const m=body.developerMetadata;
        if([...nextTags.values()].flat().some(t=>t.metadataId===m.metadataId))return send(400,{error:'duplicate metadata id'});
        nextTags.get(title).push(m);
      }else if(op==='updateCells'){
        const grid=grids.get(title);
        body.rows.forEach((row,i)=>values(row).forEach((value,j)=>{(grid[body.start.rowIndex+i]??=[])[body.start.columnIndex+j]=value;}));
      }else if(op==='appendCells')grids.get(title).push(...body.rows.map(values));
      else throw Error('Unexpected shared sheet request '+op);
    }
    for(const title of changed)f.pub.set(title,grids.get(title));
    tags=nextTags;history.push([...changed].sort());return send(200,{replies:[]});
  }
  return {serve,history};
}
module.exports={sharedBook};
