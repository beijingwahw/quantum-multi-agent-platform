"""Optional SciPy/HiGHS check for a declared coarse-to-fine preemptive lift.

Independent binary assignment feasibility model. The integral flow verifier
is the primary exact witness/certificate; the numerical MILP is a second
classical implementation, not a claimed quantum speed benchmark.
"""
from __future__ import annotations
import json
import math
import sys
import time


def solve(request):
    start = time.perf_counter()
    capacity, tasks, buckets, allocations = (request[k] for k in ("slotCapacity", "tasks", "buckets", "allocations"))
    limit = request.get("timeLimitSeconds", 10)
    if (not isinstance(capacity, list) or not 1 <= len(capacity) <= 2048
            or any(type(c) is not int or c < 0 or c > 2**53-1 for c in capacity)
            or not isinstance(tasks, list) or not 1 <= len(tasks) <= 256
            or not isinstance(buckets, list) or not 1 <= len(buckets) <= len(capacity)
            or not isinstance(allocations, list) or len(allocations) > len(tasks)*len(buckets)
            or type(limit) not in (float,int) or not math.isfinite(limit) or not 0 < limit <= 60):
        raise ValueError("invalid bounded coarse MILP request")
    by_task = {}
    for t in tasks:
        ident,r,d,w = (t[k] for k in ("id","releaseSlot","deadlineSlot","workUnits"))
        if (not isinstance(ident,str) or not ident.strip() or ident in by_task
                or any(type(v) is not int for v in (r,d,w)) or not 0<=r<d<=len(capacity) or not 1<=w<=d-r):
            raise ValueError("invalid task window")
        by_task[ident]=t
    by_bucket={};cursor=0
    for b in buckets:
        ident,a,z=(b[k] for k in ("id","startSlot","endSlot"))
        if (not isinstance(ident,str) or not ident.strip() or ident in by_bucket or type(a) is not int
                or type(z) is not int or a!=cursor or not a<z<=len(capacity)):
            raise ValueError("invalid bucket partition")
        by_bucket[ident]=b;cursor=z
    if cursor!=len(capacity):
        raise ValueError("incomplete bucket partition")
    allocation={}
    for a in allocations:
        t,b,w=(a[k] for k in ("taskId","bucketId","units"))
        if t not in by_task or b not in by_bucket or (t,b) in allocation or type(w) is not int or not 0<=w<=len(capacity):
            raise ValueError("invalid allocation")
        allocation[t,b]=w
    if any(sum(allocation.get((t,b),0) for b in by_bucket)!=by_task[t]["workUnits"] for t in by_task):
        return {"status":"coarse-infeasible","witness":None,"wallClockMs":(time.perf_counter()-start)*1000}

    import numpy as np
    import scipy
    from scipy.optimize import Bounds, LinearConstraint, milp
    from scipy.sparse import coo_array

    variables=[];row_ids=[];col_ids=[];coeffs=[];low=[];high=[]
    slot_rows={}
    def add_row(lo,hi):
        row=len(low);low.append(lo);high.append(hi);return row
    for s,cap in enumerate(capacity):
        slot_rows[s]=add_row(0,min(cap,len(tasks)))
    # All task/bucket equalities with nonzero requested work are explicit,
    # including empty rows when there are no eligible fine slots.
    for (tid,bid),units in allocation.items():
        if units==0: continue
        t,b=by_task[tid],by_bucket[bid]
        row=add_row(units,units)
        for slot in range(max(t["releaseSlot"],b["startSlot"]),min(t["deadlineSlot"],b["endSlot"])):
            col=len(variables);variables.append((tid,slot))
            if len(variables)>8192: raise ValueError("bounded coarse MILP variable cap")
            row_ids.extend([slot_rows[slot],row]);col_ids.extend([col,col]);coeffs.extend([1,1])
    if not variables:
        return {"status":"infeasible","witness":None,"solverVersion":scipy.__version__,
                "wallClockMs":(time.perf_counter()-start)*1000}
    matrix=coo_array((np.array(coeffs,dtype=float),(np.array(row_ids,dtype=np.int32),np.array(col_ids,dtype=np.int32))),
                     shape=(len(low),len(variables))).tocsc()
    result=milp(np.zeros(len(variables)), integrality=np.ones(len(variables),dtype=np.uint8),
                bounds=Bounds(np.zeros(len(variables)),np.ones(len(variables))),
                constraints=LinearConstraint(matrix,np.array(low,dtype=float),np.array(high,dtype=float)),
                options={"time_limit":float(limit),"mip_rel_gap":0.0})
    witness=None
    if result.x is not None:
        rounded=np.rint(result.x)
        if np.max(np.abs(result.x-rounded))>1e-6 or np.any((rounded!=0)&(rounded!=1)):
            raise RuntimeError("invalid numerical coarse MILP incumbent")
        by_slots={tid:[] for tid in by_task}
        for (tid,slot),value in zip(variables,rounded):
            if value==1: by_slots[tid].append(slot)
        witness=[{"taskId":tid,"slots":sorted(slots)} for tid,slots in sorted(by_slots.items())]
    status="feasible" if witness is not None else "infeasible" if result.status==2 else "unresolved"
    return {"status":status,"witness":witness,"solverVersion":scipy.__version__,
            "solverStatus":int(result.status),"wallClockMs":(time.perf_counter()-start)*1000}


if __name__=="__main__":
    print(json.dumps(solve(json.load(sys.stdin)),allow_nan=False,separators=(",",":")))
