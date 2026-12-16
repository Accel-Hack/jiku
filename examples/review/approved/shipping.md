# Shipping policy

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
