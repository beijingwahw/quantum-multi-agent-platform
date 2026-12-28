// Independent integer implementation of arXiv:2609.39705v3 Appendix F.1.
// Reproduce all maximal matching triples on the 3x3 Tanner graph, then
// compare the same-branch spatial and eight asymmetric input/output cuts.
// Build: c++ -std=c++20 -O3 scripts/surface-three-layer-oracle.cpp -o /tmp/surface-three-layer-oracle
#include <algorithm>
#include <array>
#include <bit>
#include <cstdint>
#include <iostream>
#include <vector>
using Match = std::array<int, 8>;
constexpr std::array<int,8> supports{3,54,216,384,27,36,72,432};
constexpr std::array<std::array<int,2>,8> asymmetric{{{456,457},{432,436},{420,484},{216,472},{75,79},{54,55},{39,295},{27,91}}};
std::vector<Match> matchings;
void generate(int i,int used,Match &m){
  if(i==8){
    for(int j=0;j<8;j++) if(m[j]<0 && (supports[j]&~used)!=0) return;
    matchings.push_back(m);return;
  }
  m[i]=-1;generate(i+1,used,m);
  for(int d=0;d<9;d++)if((supports[i]&(1<<d))&&!(used&(1<<d))){m[i]=d;generate(i+1,used|(1<<d),m);}
}
int rank_restricted(int mask){
  std::array<unsigned,18> piv{};
  int rank=0;
  for(int i=0;i<8;i++){
    unsigned v=static_cast<unsigned>(supports[i]&mask)<<(i<4?0:9);
    while(v){int p=31-std::countl_zero(v);if(!piv[p]){piv[p]=v;rank++;break;}v^=piv[p];}
  }
  return rank;
}
int bit(int mask,int pos){return (mask>>pos)&1;}
int asym_cut(const Match&a,const Match&b,const Match&c,int A,int B){
  int t=std::popcount(static_cast<unsigned>(A^B));
  for(int q=0;q<8;q++){
    const int j=a[q],i=b[q],k=c[q];
    if(i>=0){
      const int x=bit(A,i),y=bit(B,i);
      int ones=x+y,len=2;
      if(j>=0){ones+=bit(A,j);len++;}
      if(k>=0){ones+=bit(B,k);len++;}
      t+=std::min(ones,len-ones)-(x!=y);
    }else if(j>=0&&k>=0)t+=(bit(A,j)!=bit(B,k));
  }
  return t;
}
void print_match(const Match&m){std::cout<<'[';for(int i=0;i<8;i++){if(i)std::cout<<',';std::cout<<m[i];}std::cout<<']';}
int main(){
  Match initial{};generate(0,0,initial);
  const int M=static_cast<int>(matchings.size());
  if(M!=361){std::cerr<<"unexpected maximal matching count "<<M<<'\n';return 2;}
  std::vector<unsigned> present(M);
  std::vector<std::array<unsigned,256>> sides(M);
  std::vector<std::pair<int,int>> cuts;
  for(int mask=1;mask<256;mask++)cuts.push_back({mask,rank_restricted(mask)+rank_restricted(511^mask)-8});
  std::sort(cuts.begin(),cuts.end(),[](auto a,auto b){return a.second!=b.second?a.second>b.second:a.first<b.first;});
  for(int i=0;i<M;i++)for(int q=0;q<8;q++)if(matchings[i][q]>=0){
    present[i]|=1u<<q;
    for(int mask=1;mask<256;mask++)if(bit(mask,matchings[i][q]))sides[i][mask]|=1u<<q;
  }
  std::uint64_t total=0,spatial_pass=0,asymmetric_pass=0;
  bool first=true;
  std::cout<<"{\"matchings\":"<<M<<",\"spatialSurvivors\":[";
  for(int a=0;a<M;a++)for(int b=0;b<M;b++)for(int c=0;c<M;c++){
    total++;
    const unsigned ab=present[a]&present[b],bc=present[b]&present[c],ac=present[a]&~present[b]&present[c];
    bool ok=true;
    for(auto [mask,chi]:cuts){
      unsigned x=sides[a][mask],y=sides[b][mask],z=sides[c][mask];
      const int t=std::popcount(ab&(x^y))+std::popcount(bc&(y^z))+std::popcount(ac&(x^z));
      if(t<chi){ok=false;break;}
    }
    if(!ok)continue;
    spatial_pass++;
    std::array<int,8> t{};
    bool passed=true;
    for(int i=0;i<8;i++){t[i]=asym_cut(matchings[a],matchings[b],matchings[c],asymmetric[i][0],asymmetric[i][1]);if(t[i]<4)passed=false;}
    if(passed)asymmetric_pass++;
    if(!first)std::cout<<',';
    first=false;
    std::cout<<"{\"layers\":[";print_match(matchings[a]);std::cout<<',';print_match(matchings[b]);std::cout<<',';print_match(matchings[c]);
    std::cout<<"],\"asymmetricUpper\":[";for(int i=0;i<8;i++){if(i)std::cout<<',';std::cout<<t[i];}std::cout<<"]}";
  }
  std::cout<<"],\"triples\":"<<total<<",\"spatialPass\":"<<spatial_pass<<",\"asymmetricPass\":"<<asymmetric_pass<<"}\n";
  return (total==47045881&&spatial_pass==104&&asymmetric_pass==0)?0:3;
}
