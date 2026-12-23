//! Pure Rust, zero-dependency Reduced Ordered Binary Decision Diagram (ROBDD)
//! engine for symbolic state-machine model checking (native & WASM).

use std::collections::HashMap;

pub type BddId = u32;

pub const BDD_FALSE: BddId = 0;
pub const BDD_TRUE: BddId = 1;
pub const DEFAULT_BDD_MAX_NODES: usize = 65_536;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct BddBudgetExceeded;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct BddNode {
    var: u16,
    low: BddId,
    high: BddId,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
enum BinOp {
    And,
    Or,
    Xor,
}

pub struct BddManager {
    nodes: Vec<BddNode>,
    unique: HashMap<(u16, BddId, BddId), BddId>,
    apply_cache: HashMap<(BinOp, BddId, BddId), BddId>,
    not_cache: HashMap<BddId, BddId>,
    max_nodes: usize,
}

impl BddManager {
    pub fn new(max_nodes: usize) -> Self {
        let mut nodes = Vec::with_capacity(256);
        // Terminal placeholders at indices 0 (FALSE) and 1 (TRUE).
        nodes.push(BddNode {
            var: u16::MAX,
            low: BDD_FALSE,
            high: BDD_FALSE,
        });
        nodes.push(BddNode {
            var: u16::MAX,
            low: BDD_TRUE,
            high: BDD_TRUE,
        });
        Self {
            nodes,
            unique: HashMap::new(),
            apply_cache: HashMap::new(),
            not_cache: HashMap::new(),
            max_nodes: max_nodes.max(64),
        }
    }

    pub fn node_count(&self) -> usize {
        self.nodes.len()
    }

    #[inline]
    fn is_terminal(u: BddId) -> bool {
        u <= BDD_TRUE
    }

    #[inline]
    fn node(&self, u: BddId) -> BddNode {
        self.nodes[u as usize]
    }

    pub fn mk(&mut self, var: u16, low: BddId, high: BddId) -> Result<BddId, BddBudgetExceeded> {
        if low == high {
            return Ok(low);
        }
        let key = (var, low, high);
        if let Some(&existing) = self.unique.get(&key) {
            return Ok(existing);
        }
        if self.nodes.len() >= self.max_nodes {
            return Err(BddBudgetExceeded);
        }
        let id = self.nodes.len() as BddId;
        self.nodes.push(BddNode { var, low, high });
        self.unique.insert(key, id);
        Ok(id)
    }

    pub fn var(&mut self, var: u16) -> Result<BddId, BddBudgetExceeded> {
        self.mk(var, BDD_FALSE, BDD_TRUE)
    }

    pub fn not(&mut self, u: BddId) -> Result<BddId, BddBudgetExceeded> {
        if u == BDD_FALSE {
            return Ok(BDD_TRUE);
        }
        if u == BDD_TRUE {
            return Ok(BDD_FALSE);
        }
        if let Some(&cached) = self.not_cache.get(&u) {
            return Ok(cached);
        }
        let n = self.node(u);
        let lo = self.not(n.low)?;
        let hi = self.not(n.high)?;
        let res = self.mk(n.var, lo, hi)?;
        self.not_cache.insert(u, res);
        Ok(res)
    }

    pub fn and(&mut self, a: BddId, b: BddId) -> Result<BddId, BddBudgetExceeded> {
        self.apply(BinOp::And, a, b)
    }

    pub fn or(&mut self, a: BddId, b: BddId) -> Result<BddId, BddBudgetExceeded> {
        self.apply(BinOp::Or, a, b)
    }

    pub fn xor(&mut self, a: BddId, b: BddId) -> Result<BddId, BddBudgetExceeded> {
        self.apply(BinOp::Xor, a, b)
    }

    pub fn iff(&mut self, a: BddId, b: BddId) -> Result<BddId, BddBudgetExceeded> {
        let x = self.xor(a, b)?;
        self.not(x)
    }

    pub fn diff(&mut self, a: BddId, b: BddId) -> Result<BddId, BddBudgetExceeded> {
        let nb = self.not(b)?;
        self.and(a, nb)
    }

    fn apply(&mut self, op: BinOp, a: BddId, b: BddId) -> Result<BddId, BddBudgetExceeded> {
        match op {
            BinOp::And => {
                if a == BDD_FALSE || b == BDD_FALSE {
                    return Ok(BDD_FALSE);
                }
                if a == BDD_TRUE {
                    return Ok(b);
                }
                if b == BDD_TRUE {
                    return Ok(a);
                }
                if a == b {
                    return Ok(a);
                }
            }
            BinOp::Or => {
                if a == BDD_TRUE || b == BDD_TRUE {
                    return Ok(BDD_TRUE);
                }
                if a == BDD_FALSE {
                    return Ok(b);
                }
                if b == BDD_FALSE {
                    return Ok(a);
                }
                if a == b {
                    return Ok(a);
                }
            }
            BinOp::Xor => {
                if a == BDD_FALSE {
                    return Ok(b);
                }
                if b == BDD_FALSE {
                    return Ok(a);
                }
                if a == b {
                    return Ok(BDD_FALSE);
                }
                if a == BDD_TRUE {
                    return self.not(b);
                }
                if b == BDD_TRUE {
                    return self.not(a);
                }
            }
        }
        let (k1, k2) = if a <= b { (a, b) } else { (b, a) };
        let key = (op, k1, k2);
        if let Some(&cached) = self.apply_cache.get(&key) {
            return Ok(cached);
        }
        let na = self.node(a);
        let nb = self.node(b);
        let (top_var, a_lo, a_hi, b_lo, b_hi) = if na.var < nb.var {
            (na.var, na.low, na.high, b, b)
        } else if nb.var < na.var {
            (nb.var, a, a, nb.low, nb.high)
        } else {
            (na.var, na.low, na.high, nb.low, nb.high)
        };
        let lo = self.apply(op, a_lo, b_lo)?;
        let hi = self.apply(op, a_hi, b_hi)?;
        let res = self.mk(top_var, lo, hi)?;
        self.apply_cache.insert(key, res);
        Ok(res)
    }

    /// Fused relational product: `∃ v ∈ quant_vars . (a ∧ b)`.
    pub fn and_exists(
        &mut self,
        a: BddId,
        b: BddId,
        quant_mask: &[bool],
    ) -> Result<BddId, BddBudgetExceeded> {
        let mut cache: HashMap<(BddId, BddId), BddId> = HashMap::new();
        self.and_exists_inner(a, b, quant_mask, &mut cache)
    }

    fn and_exists_inner(
        &mut self,
        a: BddId,
        b: BddId,
        quant_mask: &[bool],
        cache: &mut HashMap<(BddId, BddId), BddId>,
    ) -> Result<BddId, BddBudgetExceeded> {
        if a == BDD_FALSE || b == BDD_FALSE {
            return Ok(BDD_FALSE);
        }
        if a == BDD_TRUE && b == BDD_TRUE {
            return Ok(BDD_TRUE);
        }
        let key = if a <= b { (a, b) } else { (b, a) };
        if let Some(&cached) = cache.get(&key) {
            return Ok(cached);
        }
        let na = self.node(a);
        let nb = self.node(b);
        let (top_var, a_lo, a_hi, b_lo, b_hi) = if na.var < nb.var {
            (na.var, na.low, na.high, b, b)
        } else if nb.var < na.var {
            (nb.var, a, a, nb.low, nb.high)
        } else {
            (na.var, na.low, na.high, nb.low, nb.high)
        };
        let lo = self.and_exists_inner(a_lo, b_lo, quant_mask, cache)?;
        let hi = self.and_exists_inner(a_hi, b_hi, quant_mask, cache)?;
        let res = if quant_mask.get(top_var as usize).copied().unwrap_or(false) {
            self.or(lo, hi)?
        } else {
            self.mk(top_var, lo, hi)?
        };
        cache.insert(key, res);
        Ok(res)
    }

    /// Order-preserving variable renaming (e.g. next-state `2k+1` -> current-state `2k`).
    ///
    /// Precondition: for all distinct `v1 < v2` appearing in `u`, `mapping[v1] < mapping[v2]`.
    pub fn rename_order_preserving(
        &mut self,
        u: BddId,
        mapping: &[u16],
    ) -> Result<BddId, BddBudgetExceeded> {
        let mut cache: HashMap<BddId, BddId> = HashMap::new();
        self.rename_inner(u, mapping, &mut cache)
    }

    fn rename_inner(
        &mut self,
        u: BddId,
        mapping: &[u16],
        cache: &mut HashMap<BddId, BddId>,
    ) -> Result<BddId, BddBudgetExceeded> {
        if Self::is_terminal(u) {
            return Ok(u);
        }
        if let Some(&cached) = cache.get(&u) {
            return Ok(cached);
        }
        let n = self.node(u);
        let lo = self.rename_inner(n.low, mapping, cache)?;
        let hi = self.rename_inner(n.high, mapping, cache)?;
        let new_var = mapping[n.var as usize];
        let res = self.mk(new_var, lo, hi)?;
        cache.insert(u, res);
        Ok(res)
    }

    /// Exact number of satisfying assignments over `active_vars` (sorted ascending).
    pub fn sat_count(&self, u: BddId, active_vars: &[u16]) -> u64 {
        if u == BDD_FALSE {
            return 0;
        }
        let mut memo: HashMap<(BddId, usize), u64> = HashMap::new();
        self.sat_count_inner(u, 0, active_vars, &mut memo)
    }

    fn sat_count_inner(
        &self,
        u: BddId,
        pos: usize,
        active_vars: &[u16],
        memo: &mut HashMap<(BddId, usize), u64>,
    ) -> u64 {
        if u == BDD_FALSE {
            return 0;
        }
        if u == BDD_TRUE {
            let rem = active_vars.len().saturating_sub(pos);
            return if rem >= 63 { u64::MAX } else { 1u64 << rem };
        }
        if let Some(&cached) = memo.get(&(u, pos)) {
            return cached;
        }
        let n = self.node(u);
        let mut idx = pos;
        let mut skipped = 0u32;
        while idx < active_vars.len() && active_vars[idx] < n.var {
            skipped += 1;
            idx += 1;
        }
        let next_pos = if idx < active_vars.len() && active_vars[idx] == n.var {
            idx + 1
        } else {
            idx
        };
        let lo_cnt = self.sat_count_inner(n.low, next_pos, active_vars, memo);
        let hi_cnt = self.sat_count_inner(n.high, next_pos, active_vars, memo);
        let sum = lo_cnt.saturating_add(hi_cnt);
        let res = if skipped >= 63 {
            if sum > 0 { u64::MAX } else { 0 }
        } else {
            sum.saturating_mul(1u64 << skipped)
        };
        memo.insert((u, pos), res);
        res
    }

    /// Returns one satisfying boolean assignment over `active_vars` (missing vars default to `false`).
    pub fn any_sat(&self, u: BddId, active_vars: &[u16]) -> Option<Vec<bool>> {
        if u == BDD_FALSE {
            return None;
        }
        let mut assigned: HashMap<u16, bool> = HashMap::new();
        let mut cur = u;
        while cur != BDD_TRUE {
            let n = self.node(cur);
            if n.low != BDD_FALSE {
                assigned.insert(n.var, false);
                cur = n.low;
            } else {
                assigned.insert(n.var, true);
                cur = n.high;
            }
        }
        Some(
            active_vars
                .iter()
                .map(|v| assigned.get(v).copied().unwrap_or(false))
                .collect(),
        )
    }

    /// Encodes a fixed-width integer `val` over `vars` (LSB first).
    pub fn encode_uint(&mut self, vars: &[u16], val: usize) -> Result<BddId, BddBudgetExceeded> {
        let mut acc = BDD_TRUE;
        for (bit, &v) in vars.iter().enumerate() {
            let lit = if ((val >> bit) & 1) == 1 {
                self.var(v)?
            } else {
                let x = self.var(v)?;
                self.not(x)?
            };
            acc = self.and(acc, lit)?;
        }
        Ok(acc)
    }

    /// Encodes bit-for-bit equality `vars_a == vars_b` (frame condition for unchanged axes/flags).
    pub fn encode_eq(&mut self, vars_a: &[u16], vars_b: &[u16]) -> Result<BddId, BddBudgetExceeded> {
        let mut acc = BDD_TRUE;
        for (&va, &vb) in vars_a.iter().zip(vars_b.iter()) {
            let a = self.var(va)?;
            let b = self.var(vb)?;
            let eq = self.iff(a, b)?;
            acc = self.and(acc, eq)?;
        }
        Ok(acc)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn bdd_boolean_identities_and_model_counting() {
        let mut bdd = BddManager::new(1024);
        let x = bdd.var(0).unwrap();
        let y = bdd.var(1).unwrap();
        let nx = bdd.not(x).unwrap();
        assert_eq!(bdd.and(x, nx).unwrap(), BDD_FALSE);
        assert_eq!(bdd.or(x, nx).unwrap(), BDD_TRUE);

        let x_or_y = bdd.or(x, y).unwrap();
        assert_eq!(bdd.sat_count(x_or_y, &[0, 1]), 3);
        assert_eq!(bdd.sat_count(x_or_y, &[0, 1, 2]), 6);
        assert!(bdd.any_sat(x_or_y, &[0, 1]).is_some());
        assert!(bdd.any_sat(BDD_FALSE, &[0, 1]).is_none());
    }

    #[test]
    fn bdd_relational_image_and_preimage_on_4_state_counter() {
        // 2-bit counter: 0 -> 1 -> 2 -> 3
        let mut bdd = BddManager::new(2048);
        let cur = [0u16, 2u16];
        let nxt = [1u16, 3u16];
        let quant_cur = vec![true, false, true, false];
        let nxt_to_cur = vec![0u16, 0u16, 2u16, 2u16];

        let mut trans = BDD_FALSE;
        for s in 0..3 {
            let from = bdd.encode_uint(&cur, s).unwrap();
            let to = bdd.encode_uint(&nxt, s + 1).unwrap();
            let edge = bdd.and(from, to).unwrap();
            trans = bdd.or(trans, edge).unwrap();
        }

        let mut reach = bdd.encode_uint(&cur, 0).unwrap();
        let mut steps = 0;
        loop {
            let img_nxt = bdd.and_exists(reach, trans, &quant_cur).unwrap();
            let img = bdd.rename_order_preserving(img_nxt, &nxt_to_cur).unwrap();
            let next_reach = bdd.or(reach, img).unwrap();
            if next_reach == reach {
                break;
            }
            reach = next_reach;
            steps += 1;
        }
        assert_eq!(steps, 3);
        assert_eq!(bdd.sat_count(reach, &cur), 4);
    }
}
