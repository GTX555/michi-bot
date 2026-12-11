pub fn estimate_context_window(model: &str) -> u64 {
    let m = model.to_lowercase();
    if m.contains("gemini") {
        1_000_000
    } else if m.contains("gpt-4.1") {
        1_047_576
    } else if m.contains("claude") || m.contains("o3") || m.contains("o1") || m.contains("o4") {
        200_000
    } else if m.contains("grok-3") || m.contains("grok-2") || m.contains("deepseek") {
        131_072
    } else {
        128_000
    }
}

/// Returns estimated USD cost based on public per-million token rates (input, output).
/// Returns 0.0 for local models (`ollama`, `lmstudio`) and `agy-cli`.
pub fn estimate_cost_usd(
    provider_kind: &str,
    model: &str,
    input_tokens: u64,
    output_tokens: u64,
) -> f64 {
    if matches!(provider_kind, "agy-cli" | "ollama" | "lmstudio") {
        return 0.0;
    }

    let m = model.to_lowercase();
    let (in_per_m, out_per_m) = if m.contains("gpt-4.1-nano") {
        (0.10, 0.40)
    } else if m.contains("gpt-4.1-mini") {
        (0.40, 1.60)
    } else if m.contains("gpt-4.1") {
        (2.00, 8.00)
    } else if m.contains("gpt-4o-mini") {
        (0.15, 0.60)
    } else if m.contains("gpt-4o") {
        (2.50, 10.00)
    } else if m.contains("o3-mini") || m.contains("o4-mini") {
        (1.10, 4.40)
    } else if m.contains("o3") || m.contains("o1") {
        (10.00, 40.00)
    } else if m.contains("claude-opus") {
        (15.00, 75.00)
    } else if m.contains("claude-3-5-haiku") || m.contains("claude-haiku") {
        (0.80, 4.00)
    } else if m.contains("claude") {
        (3.00, 15.00)
    } else if m.contains("gemini-2.5-pro") {
        (1.25, 10.00)
    } else if m.contains("gemini-2.5-flash") {
        (0.15, 0.60)
    } else if m.contains("gemini-2.0-flash") {
        (0.10, 0.40)
    } else if m.contains("gemini") {
        (0.30, 1.20)
    } else if m.contains("grok-3-mini") {
        (0.30, 0.50)
    } else if m.contains("grok-3") || m.contains("grok-2") {
        (3.00, 15.00)
    } else if m.contains("deepseek-reasoner") {
        (0.55, 2.19)
    } else if m.contains("deepseek") {
        (0.27, 1.10)
    } else {
        (1.00, 3.00)
    };

    (input_tokens as f64 / 1_000_000.0) * in_per_m
        + (output_tokens as f64 / 1_000_000.0) * out_per_m
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn context_windows_and_costs_calculate_accurately() {
        assert_eq!(estimate_context_window("gemini-2.5-flash"), 1_000_000);
        assert_eq!(estimate_context_window("gpt-4.1"), 1_047_576);
        assert_eq!(estimate_context_window("claude-sonnet-4"), 200_000);

        assert_eq!(estimate_cost_usd("ollama", "llama3.2", 10_000, 2_000), 0.0);
        assert_eq!(estimate_cost_usd("agy-cli", "gemini-4-neon-high", 10_000, 2_000), 0.0);

        let gpt41 = estimate_cost_usd("openai", "gpt-4.1", 1_000_000, 1_000_000);
        assert!((gpt41 - 10.0).abs() < 1e-6);

        let claude = estimate_cost_usd("anthropic", "claude-sonnet-4", 500_000, 100_000);
        assert!((claude - 3.0).abs() < 1e-6);
    }
}
