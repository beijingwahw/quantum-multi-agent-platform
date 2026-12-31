// Bounded exact projective triple collision census over GF(7).
// Prefix keys are only a partition/hash filter; every collision is
// independently compared in all quotient syndrome coordinates.
#include <array>
#include <algorithm>
#include <cstdint>
#include <cstdio>
#include <filesystem>
#include <iostream>
#include <stdexcept>
#include <string>
#include <vector>
using namespace std;
struct Col { array<uint8_t,64> s{}; };
struct Rec { uint64_t key,data; };
static_assert(sizeof(Rec)==16);
struct Sig { uint64_t key; int scale; };
const int inv[7]={0,1,4,5,2,3,6};
vector<Col> cols;int rows;
inline int m7(int x){return x%7;}
inline Sig signature(int a,int b,int c,int e,int f){
 int lead=0,scale=0;
 for(;lead<rows;lead++){scale=m7(cols[a].s[lead]+e*cols[b].s[lead]+f*cols[c].s[lead]);if(scale)break;}
 if(lead==rows)return {0,0};
 uint64_t key=lead+1;
 for(int k=lead;k<lead+15;k++){
   int x=k<rows?cols[a].s[k]+e*cols[b].s[k]+f*cols[c].s[k]:0;
   key=key*7+m7(m7(x)*inv[scale]);
 }
 return {key,scale};
}
uint64_t pack(int a,int b,int c,int e,int f,int scale){
 return uint64_t(a)|(uint64_t(b)<<9)|(uint64_t(c)<<18)|(uint64_t(e)<<27)|(uint64_t(f)<<30)|(uint64_t(scale)<<33);
}
struct Triple{int a,b,c,e,f,scale;};
Triple unpack(uint64_t x){return {int(x&511),int((x>>9)&511),int((x>>18)&511),int((x>>27)&7),int((x>>30)&7),int((x>>33)&7)};}
uint64_t hashkey(uint64_t x){x^=x>>30;x*=0xbf58476d1ce4e5b9ULL;x^=x>>27;x*=0x94d049bb133111ebULL;return x^(x>>31);}
bool equal(Triple a,Triple b){
 for(int i=0;i<rows;i++){
  int x=b.scale*(cols[a.a].s[i]+a.e*cols[a.b].s[i]+a.f*cols[a.c].s[i])+
        (7-a.scale)*(cols[b.a].s[i]+b.e*cols[b.b].s[i]+b.f*cols[b.c].s[i]);
  if(m7(x))return false;
 }
 return true;
}
int main(int argc,char** argv){
 try{
  int n,shards;uint64_t cap,maxBytes,maxShardEntries;
  if(argc!=2||!(cin>>n>>rows>>cap>>maxBytes>>shards>>maxShardEntries)||n<3||n>343||rows<1||rows>64||
    cap>200000000ULL||maxBytes>3200000000ULL||shards<2||shards>128||maxShardEntries>10000000ULL)return 2;
  cols.resize(n);
  for(auto &c:cols)for(int j=0;j<rows;j++){int x;cin>>x;if(x<0||x>6)return 2;c.s[j]=x;}
  filesystem::path dir=argv[1];
  if(!filesystem::is_directory(dir)||!filesystem::is_empty(dir))throw runtime_error("shard directory must be empty");
  vector<FILE*> files(shards);vector<string> paths(shards);vector<uint64_t> sizes(shards,0);
  for(int s=0;s<shards;s++){paths[s]=(dir/("shard-"+to_string(s)+".bin")).string();files[s]=fopen(paths[s].c_str(),"wb");if(!files[s])throw runtime_error("open shard");setvbuf(files[s],nullptr,_IOFBF,1<<18);}
  uint64_t count=0,compared=0;
  for(int a=0;a<n;a++)for(int b=a+1;b<n;b++)for(int c=b+1;c<n;c++)for(int e=1;e<7;e++)for(int f=1;f<7;f++){
    if(count==cap||count>=maxBytes/sizeof(Rec)){cout<<"{\"status\":\"budget-exhausted\",\"entries\":"<<count<<"}\n";return 0;}
    auto s=signature(a,b,c,e,f);
    if(s.key==0){cout<<"{\"status\":\"lower-weight-contradiction\",\"entries\":"<<count<<"}\n";return 0;}
    int shard=hashkey(s.key)%shards;
    if(sizes[shard]==maxShardEntries){cout<<"{\"status\":\"shard-budget-exhausted\",\"entries\":"<<count<<"}\n";return 0;}
    Rec r{s.key,pack(a,b,c,e,f,s.scale)};
    if(fwrite(&r,sizeof(r),1,files[shard])!=1)throw runtime_error("write shard");
    sizes[shard]++;count++;
  }
  for(auto f:files)if(fclose(f))throw runtime_error("close shard");
  cerr<<"generated "<<count<<" triples\n";
  for(int s=0;s<shards;s++){
    vector<Rec> recs(sizes[s]);
    FILE* f=fopen(paths[s].c_str(),"rb");if(!f)throw runtime_error("read shard");
    if(fread(recs.data(),sizeof(Rec),recs.size(),f)!=recs.size())throw runtime_error("truncated shard");
    fclose(f);
    sort(recs.begin(),recs.end(),[](auto a,auto b){return a.key!=b.key?a.key<b.key:a.data<b.data;});
    for(size_t l=0;l<recs.size();){
      size_t end=l+1;while(end<recs.size()&&recs[end].key==recs[l].key)end++;
      for(size_t i=l;i<end;i++)for(size_t j=i+1;j<end;j++){
        compared++;
        Triple a=unpack(recs[i].data),b=unpack(recs[j].data);
        if(!equal(a,b))continue;
        array<int,6> idx{a.a,a.b,a.c,b.a,b.b,b.c};
        auto sorted=idx;sort(sorted.begin(),sorted.end());
        if(adjacent_find(sorted.begin(),sorted.end())!=sorted.end()){
          cout<<"{\"status\":\"lower-weight-contradiction\",\"entries\":"<<count<<",\"compared\":"<<compared<<"}\n";return 0;
        }
        cout<<"{\"status\":\"witness\",\"entries\":"<<count<<",\"compared\":"<<compared<<",\"indices\":[";
        for(int i=0;i<6;i++){if(i)cout<<",";cout<<idx[i];}
        cout<<"],\"errors\":["<<b.scale<<","<<m7(b.scale*a.e)<<","<<m7(b.scale*a.f)<<","<<7-a.scale<<","<<m7((7-a.scale)*b.e)<<","<<m7((7-a.scale)*b.f)<<"]}\n";return 0;
      }
      l=end;
    }
    filesystem::remove(paths[s]);
    if(s%8==7)cerr<<"processed "<<s+1<<"/"<<shards<<" shards\n";
  }
  cout<<"{\"status\":\"excluded\",\"entries\":"<<count<<",\"compared\":"<<compared<<"}\n";
 }catch(exception& e){cerr<<e.what()<<"\n";return 3;}
}
