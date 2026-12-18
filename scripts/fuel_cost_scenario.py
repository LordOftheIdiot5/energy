"""Separate profit-free cost scenario from observed and calibrated retail prices."""
import math

def cost_scenario(product,road_duty,co2_duty,operating_costs,*,vat=.25,observed=None):
    """All cost inputs are NOK/l excluding VAT. Costs must be explicit assumptions."""
    required={"transport_storage","blending_adjustment","station_operations","other_supply_chain_cost"}
    if set(operating_costs)!=required:
        raise ValueError("Explicit cost assumptions required for all categories")
    values=[product,road_duty,co2_duty,vat,*operating_costs.values()]
    if any(type(v) not in (int,float) or not math.isfinite(v) or v<0 for v in values):
        raise ValueError("Invalid cost assumption")
    if vat>1: raise ValueError("VAT must be fractional")
    benchmark=(product+road_duty+co2_duty)*(1+vat)
    subtotal=product+road_duty+co2_duty+sum(operating_costs.values())
    total=subtotal*(1+vat)
    if observed is not None and (type(observed) not in (int,float) or not math.isfinite(observed) or observed<=0):
        raise ValueError("Invalid observed retail price")
    return dict(benchmark=benchmark,operating_costs=dict(operating_costs),vat_amount=subtotal*vat,
                estimated_cost_price=total,observed=observed,
                unexplained_retail_gap=None if observed is None else observed-total,
                status="Illustrative cost scenario; not measured station profit",
                notice="Refined product benchmark may already include upstream profit. Assumptions exclude additional profit only to the extent specified; retail gap is not verified profit.")
