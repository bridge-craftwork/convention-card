//! BBA's Precision cards, imported through the standard vocabulary (the
//! pack snapshot in `spec/pack.json`), play the strong club: the
//! `System type = 3` preset derives the precision_1c fields
//! (`[[derived]]` in `spec/formats/bbsa-map.toml`).
//!
//! The engine reads its stock BBA Precision cards this way; a build against
//! an older map silently plays them as natural 2/1 cards (rusty-bidding-bot,
//! 2026-12-14), so this pins what the preset must give.

use bridge_card::{bbsa, standard, Card, Value};

fn import(name: &str) -> Card {
    let path = format!(
        "{}/tests/fixtures/bbsa/{name}.bbsa",
        env!("CARGO_MANIFEST_DIR")
    );
    let text = std::fs::read_to_string(&path).expect("the fixture is there");
    let v = standard::vocabulary().expect("the standard vocabulary loads");
    bbsa::import(&v, &text, Some(name))
        .expect("the card imports")
        .0
}

fn text(card: &Card, path: &str) -> Option<String> {
    match card.effective(path) {
        Some(Value::Text(s)) => Some(s.clone()),
        _ => None,
    }
}

#[test]
fn bbas_precision_cards_play_the_strong_club() {
    for name in ["Precision", "Precision-14-16"] {
        let card = import(name);
        assert!(
            card.is_on("minor_openings.precision_1c.play"),
            "{name}: precision_1c"
        );
        assert!(
            card.is_on("general.forcing_opening_1c"),
            "{name}: forcing 1C"
        );
        assert!(
            !card.is_on("general.forcing_opening_2c"),
            "{name}: no strong 2C"
        );
        assert_eq!(
            text(&card, "minor_openings.precision_1c.responses").as_deref(),
            Some("strength"),
            "{name}: responses"
        );
        assert_eq!(
            text(&card, "minor_openings.precision_1c.two_nt_opening").as_deref(),
            Some("bba"),
            "{name}: 2NT opening"
        );
        assert!(
            card.is_on("two_level.precision_2d.play"),
            "{name}: Precision 2D"
        );
        assert_eq!(
            text(&card, "two_level.precision_2d.shapes").as_deref(),
            Some("with_4315"),
            "{name}: 2D shapes"
        );
        assert_eq!(
            card.effective("minor_openings.precision_1c.min_hcp"),
            Some(&Value::Int(16)),
            "{name}: 1C floor"
        );
    }
    // Balanced above the 1NT range: 16+ over a 13-15 notrump, 17+ over 14-16.
    for (name, floor) in [("Precision", 16), ("Precision-14-16", 17)] {
        assert_eq!(
            import(name).effective("minor_openings.precision_1c.min_hcp_balanced"),
            Some(&Value::Int(floor)),
            "{name}: balanced 1C floor"
        );
    }
}
