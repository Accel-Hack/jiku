# Order & Shipping Specification (Markdown-Embedded Jiku)

This specification lives in standard Markdown alongside design rationale while embedding verifiable Jiku blocks directly in fenced ` ```jiku ` code blocks.

## Shipping Policy

Free shipping applies to Pro members and to Free members spending at least $50.

```jiku
[[decision_table #shipping]] "Shipping Fee Rules"
hit_policy = unique
condition_domains.tier = ["pro", "free"]
condition_domains.total = ["< 50", ">= 50"]
| "tier" | "total" => "fee" |
| --- | --- => --- |
| "pro" | "*" => "free" |
| "free" | >= 50 => "free" |
| "free" | < 50 => "$5" |
```

## Order Lifecycle

Orders cannot ship until payment has been captured.

```jiku
[[state_transitions #lifecycle]] "Order & Payment Lifecycle"
mode = multi

[axis #order] "Order"
initial = draft
terminal = [shipped]
draft -> confirmed : "confirm"
confirmed -> shipped : "ship" { requires.axes.payment = [captured] }

[axis #payment] "Payment"
initial = unpaid
terminal = [captured]
unpaid -> captured : "capture" { requires.axes.order = [confirmed] }

[invariant #no_unpaid_ship] "Never ship an unpaid order"
forbid.axes.order = [shipped]
forbid.axes.payment = [unpaid]
```

## Verification Cases

```jiku
[[acceptance_criteria #ac]] "Shipping Acceptance Cases"

[scenario] "Shipping fee evaluation"
given = "Member tier and order total are provided"
when = "Shipping fee is calculated"
then = "Result matches the shipping decision table"
ref = &#shipping

[case #AC-1]
input.tier = "pro"
input.total = 30
expected = "free"

[case #AC-2]
input.tier = "free"
input.total = 30
expected = "$5"
```
