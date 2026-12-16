# Shipping policy

Free shipping applies to Pro members and to Free members spending at least $60.

```jiku
[[decision_table #shipping]] "Shipping Fee Rules"
hit_policy = unique
condition_domains.tier = ["pro", "free"]
condition_domains.total = ["< 60", ">= 60"]
| "tier" | "total" => "fee" |
| --- | --- => --- |
| "pro" | "*" => "free" |
| "free" | >= 60 => "free" |
| "free" | < 60 => "$5" |
```
