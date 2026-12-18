"""Walk-forward calibration of Norwegian monthly retail benchmark residuals."""
from statistics import median,mean
from datetime import date
import math

def backtest(rows,min_train=4):
    rows=sorted(rows,key=lambda r:r["month"])
    if len({r["month"] for r in rows})!=len(rows): raise ValueError("Duplicate month")
    for r in rows:
        date.fromisoformat(r["month"].replace("M","-")+"-01")
        if not all(isinstance(r[k],(int,float)) and math.isfinite(r[k]) and r[k]>0 for k in ("observed","benchmark")):
            raise ValueError("Invalid price")
    if len(rows)<=min_train: raise ValueError("Insufficient monthly history")
    predictions=[]
    for i in range(min_train,len(rows)):
        train=rows[:i]
        current=rows[i]
        residuals=[r["observed"]-r["benchmark"] for r in train]
        models={"uncalibrated":current["benchmark"],
                "expanding_median":current["benchmark"]+median(residuals),
                "rolling_3_median":current["benchmark"]+median(residuals[-3:]),
                "persistence":train[-1]["observed"]}
        predictions.append(dict(month=current["month"],observed=current["observed"],models=models))
    scores={}
    for model in predictions[0]["models"]:
        errors=[r["models"][model]-r["observed"] for r in predictions]
        scores[model]=dict(mae=mean(map(abs,errors)),bias=mean(errors),rmse=math.sqrt(mean(e*e for e in errors)),n=len(errors))
    return dict(scores=scores,predictions=predictions,notice="Retrospective same-week nowcast; not a future forecast. Training uses earlier months only.")
