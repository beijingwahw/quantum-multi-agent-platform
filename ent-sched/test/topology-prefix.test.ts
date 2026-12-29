import {strict as assert} from "node:assert";
import {test} from "node:test";
import {Topology,type NetSpec,type LinkSpec} from "../src/net/topology.js";
const edge=(id:string,a:string,b:string,p=1):LinkSpec=>({id,a,b,p,f0:1,slots:1});
test("more than 200 DFS completions cannot hide a direct path",()=>{
  const inner=Array.from({length:7},(_,k)=>String(k)),links:LinkSpec[]=[];
  for(let i=0;i<inner.length;i++){
    links.push(edge("s"+i,"s",inner[i]!));
    for(let j=0;j<i;j++)links.push(edge(i+"-"+j,inner[i]!,inner[j]!));
    links.push(edge("d"+i,inner[i]!,"d"));
  }
  links.push(edge("direct","s","d",.01));
  const t=new Topology({nodes:["s",...inner,"d"],links,qSwap:1});
  assert.deepEqual(t.kShortestPaths("s","d",1),[{links:["direct"],et:100}]);
  assert.equal(t.kShortestPaths("s","d",3)[1]!.links.length,2);
  assert.throws(()=>t.kShortestPaths("s","d",10,1),/TOPOLOGY_SEARCH_BUDGET/);
});
test("certified path prefix agrees with independent all-simple DFS across 40 seeded small graphs",()=>{
  let seed=17;const rnd=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/2**32);
  for(let z=0;z<40;z++){
    const nodes=Array.from({length:5},(_,i)=>String(i)),links:LinkSpec[]=[];
    for(let a=0;a<nodes.length;a++)for(let b=a+1;b<nodes.length;b++)if(rnd()<.65)links.push(edge(a+"-"+b,String(a),String(b),[0,.25,.5,1][Math.floor(rnd()*4)]));
    const net:NetSpec={nodes,links,qSwap:1},t=new Topology(net);
    const all:Array<{links:string[];et:number}>=[];
    function dfs(v:string,path:string[],visited:Set<string>,cost:number):void{
      if(v==="4"){all.push({links:path,et:cost});return;}
      for(const l of links){
        const u=l.a===v?l.b:l.b===v?l.a:undefined;
        if(u===undefined||visited.has(u))continue;
        dfs(u,[...path,l.id],new Set([...visited,u]),cost+1/l.p);
      }
    }
    dfs("0",[],new Set(["0"]),0);all.sort((a,b)=>a.links.length-b.links.length||(a.et<b.et?-1:a.et>b.et?1:0));
    const actual=t.kShortestPaths("0","4",5);
    assert.deepEqual(actual.map(a=>[a.links.length,a.et]),all.slice(0,5).map(a=>[a.links.length,a.et]));
    assert.equal(new Set(actual.map(x=>x.links.join(","))).size,actual.length);
  }
});
