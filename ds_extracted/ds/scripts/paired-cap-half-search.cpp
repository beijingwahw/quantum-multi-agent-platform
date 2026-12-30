#include <array>
#include <cstdint>
#include <iostream>
#include <unordered_map>
#include <vector>
#include <stdexcept>
using namespace std;
struct Col { array<uint8_t,64> s{}; };
struct Entry { int a,b,e,scale; };
struct Sig { uint64_t key; int scale; };
const int inv[7]={0,1,4,5,2,3,6};
vector<Col> cols; int rows;
inline int m7(int x){return x%7;}
inline Sig signature(int a,int b,int e,int c=-1,int f=0){
  int lead=0,scale=0;
  for(;lead<rows;lead++){
    int x=cols[a].s[lead]+(b<0?0:e*cols[b].s[lead])+(c<0?0:f*cols[c].s[lead]);
    scale=m7(x);if(scale)break;
  }
  if(lead==rows)return {0,0};
  uint64_t key=lead+1;
  for(int k=lead;k<lead+15;k++){
    int x=k<rows?cols[a].s[k]+(b<0?0:e*cols[b].s[k])+(c<0?0:f*cols[c].s[k]):0;
    key=key*7+m7(m7(x)*inv[scale]);
  }
  return {key,scale};
}
int main(){
  int n,target;uint64_t cap;
  if(!(cin>>n>>rows>>target>>cap)||n<1||n>343||rows<1||rows>64||(target!=3&&target!=4&&target!=5)||cap>200000000ULL)return 2;
  cols.resize(n);
  for(auto &c:cols)for(int j=0;j<rows;j++){int x;cin>>x;if(x<0||x>6)return 2;c.s[j]=x;}
  unordered_multimap<uint64_t,Entry> left;
  left.reserve(target==3?n:n*(n-1)*3);
  if(target==3){
    for(int a=0;a<n;a++){auto s=signature(a,-1,0);if(s.key)left.emplace(s.key,Entry{a,-1,0,s.scale});}
  }else{
    for(int a=0;a<n;a++)for(int b=a+1;b<n;b++)for(int e=1;e<7;e++){
      auto s=signature(a,b,e);if(s.key)left.emplace(s.key,Entry{a,b,e,s.scale});
    }
  }
  uint64_t checked=0,hits=0;
  auto test=[&](int i,int j,int e,int k,int f){
    auto s=signature(i,j,e,k,f);
    if(!s.key)return false;
    auto range=left.equal_range(s.key);
    for(auto it=range.first;it!=range.second;++it){
      auto z=it->second;int last=z.b<0?z.a:z.b;if(last>=i)continue;
      hits++;
      bool yes=true;
      int lc0=s.scale,rc0=7-z.scale;
      for(int r=0;r<rows;r++){
        int x=lc0*(cols[z.a].s[r]+(z.b<0?0:z.e*cols[z.b].s[r]))+
          rc0*(cols[i].s[r]+e*cols[j].s[r]+(k<0?0:f*cols[k].s[r]));
        if(m7(x)){yes=false;break;}
      }
      if(!yes)continue;
      cout<<"{\"status\":\"witness\",\"checked\":"<<checked<<",\"hashHits\":"<<hits<<",\"leftEntries\":"<<left.size()<<",\"indices\":["<<z.a;
      if(z.b>=0)cout<<","<<z.b;
      cout<<","<<i<<","<<j;if(k>=0)cout<<","<<k;
      cout<<"],\"errors\":["<<lc0;
      if(z.b>=0)cout<<","<<m7(lc0*z.e);
      cout<<","<<rc0<<","<<m7(rc0*e);if(k>=0)cout<<","<<m7(rc0*f);
      cout<<"]}\n";return true;
    }
    return false;
  };
  if(target<=4){
    for(int i=target==3?1:2;i<n;i++)for(int j=i+1;j<n;j++)for(int e=1;e<7;e++){
      if(checked==cap){cout<<"{\"status\":\"budget-exhausted\",\"checked\":"<<checked<<"}\n";return 0;}
      checked++;if(test(i,j,e,-1,0))return 0;
    }
  }else{
    for(int i=2;i<n;i++)for(int j=i+1;j<n;j++)for(int k=j+1;k<n;k++)for(int e=1;e<7;e++)for(int f=1;f<7;f++){
      if(checked==cap){cout<<"{\"status\":\"budget-exhausted\",\"checked\":"<<checked<<"}\n";return 0;}
      checked++;if(test(i,j,e,k,f))return 0;
    }
  }
  cout<<"{\"status\":\"excluded\",\"checked\":"<<checked<<",\"hashHits\":"<<hits<<",\"leftEntries\":"<<left.size()<<"}\n";
}
