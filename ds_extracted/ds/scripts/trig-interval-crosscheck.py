import json,sys
import mpmath as mp
mp.mp.dps=150
obj=json.load(sys.stdin);scale=mp.mpf(obj["scale"])
for x in obj["cases"]:
    den=int(x["denominator"]);num=int(x["numerator"])%(2*den)
    theta=mp.pi*num/den
    if (2*num)%den==0:
        q=(2*num//den)%4; values={"cos":[1,0,-1,0][q],"sin":[0,1,0,-1][q]}
    else: values={"cos":mp.cos(theta),"sin":mp.sin(theta)}
    for name,v in values.items():
        lo=mp.mpf(x[name][0])/scale;hi=mp.mpf(x[name][1])/scale
        if not lo<=v<=hi: raise AssertionError((x,name,str(v),str(lo),str(hi)))
print(json.dumps({"angles":len(obj["cases"]),"enclosures":2*len(obj["cases"]),"mpmathVersion":mp.__version__,"decimalPrecision":mp.mp.dps}))
