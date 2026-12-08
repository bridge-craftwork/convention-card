//! Round trips over real cards: the Practice-Bidding-Scenarios `.bbsa` set
//! (current and older layouts) and the Bridge-Classroom seed card.

use std::fs;
use std::path::{Path, PathBuf};

use bridge_card::{bbsa, Card, Value, Vocabulary};

/// Card schema 2's field list, frozen (`tests/fixtures/schema2/`), with this
/// repository's `.bbsa` map.
fn vocab() -> Vocabulary {
    let here = Path::new(env!("CARGO_MANIFEST_DIR"));
    let read = |rel: &str| fs::read_to_string(here.join(rel)).unwrap();
    Vocabulary::parse(
        &read("tests/fixtures/schema2/fields.toml"),
        &read("../../spec/formats/bbsa-map.toml"),
    )
    .expect("the schema 2 fixture loads")
}

fn bbsa_fixtures() -> Vec<PathBuf> {
    let dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/bbsa");
    let mut files: Vec<_> = fs::read_dir(dir)
        .unwrap()
        .map(|e| e.unwrap().path())
        .filter(|p| p.extension().is_some_and(|e| e == "bbsa"))
        .collect();
    files.sort();
    assert!(files.len() >= 18);
    files
}

fn layout_of(text: &str) -> Vec<String> {
    bbsa::parse(text)
        .unwrap()
        .into_iter()
        .map(|(k, _)| k)
        .collect()
}

#[test]
fn every_bbsa_fixture_round_trips() {
    let current_layout = layout_of(&bbsa::export(&Card::new(&vocab())).0);
    for path in bbsa_fixtures() {
        let text = fs::read_to_string(&path).unwrap();
        let name = path.file_stem().unwrap().to_str().unwrap();
        let (card, report) = bbsa::import(&vocab(), &text, Some(name)).unwrap();
        assert!(report.warnings.is_empty(), "{name}: {:?}", report.warnings);
        let (exported, _) = bbsa::export(&card);

        if layout_of(&text) == current_layout {
            // Same layout: export must reproduce the file exactly.
            assert_eq!(exported, text, "{name}: export differs from the original");
        } else {
            // Older layout: every setting must survive. Keys the old layout
            // lacked are written as 0, so they come back as explicit "off".
            let (again, _) = bbsa::import(&vocab(), &exported, Some(name)).unwrap();
            for (path, value) in card.values() {
                assert_eq!(
                    again.get(path),
                    Some(value),
                    "{name}: {path} changed on re-import"
                );
            }
            for (path, value) in again.values() {
                if card.get(path).is_none() {
                    assert_eq!(
                        value,
                        &Value::Bool(false),
                        "{name}: {path} appeared on re-import"
                    );
                }
            }
        }

        // Card JSON round trip.
        let (from_json, load) = Card::from_json(&vocab(), &card.to_json_string()).unwrap();
        assert!(load.is_clean(), "{name}: {load:?}");
        assert_eq!(from_json, card, "{name}: JSON round trip changed the card");
    }
}

#[test]
fn default_card_imports_expected_settings() {
    let text = fs::read_to_string(
        Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/bbsa/21GF-DEFAULT.bbsa"),
    )
    .unwrap();
    let (card, report) = bbsa::import(&vocab(), &text, None).unwrap();
    assert_eq!(
        card.get("general.system_category"),
        Some(&Value::Text("two_over_one".into()))
    );
    assert_eq!(card.get("notrump.one_nt.range_min"), Some(&Value::Int(15)));
    // The system preset expands into the structural fields (`[[derived]]`).
    assert!(card.is_on("major_openings.five_card_majors"));
    assert_eq!(
        card.get("major_openings.min_length_1st_2nd"),
        Some(&Value::Int(5))
    );
    assert!(card.is_on("major_openings.two_over_one.play"));
    assert!(card.is_on("general.forcing_opening_2c"));
    assert!(!card.is_on("general.forcing_opening_1c"));
    assert!(!card.is_on("minor_openings.one_club.art_forcing"));
    assert!(card.is_on("notrump.smolen.play"));
    assert!(card.is_on("slam.rkcb.play"));
    assert_eq!(
        card.get("slam.rkcb.style"),
        Some(&Value::Text("1430".into()))
    );
    // "Drury = 0, Reverse drury = 1": BBA's two lines are alternatives, and
    // this card plays Drury the reverse way.
    assert!(card.is_on("major_openings.drury.play"));
    assert!(card.is_on("major_openings.drury.reverse"));
    // Passthrough keys are exactly the unmapped ones.
    for (key, _) in &report.passthrough {
        assert!(vocab().bbsa_mapping().get(key).is_none());
    }
}

#[test]
fn sayc_card_opens_five_card_majors() {
    let text = fs::read_to_string(
        Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/bbsa/Basic-Bridge.bbsa"),
    )
    .unwrap();
    let (card, _) = bbsa::import(&vocab(), &text, None).unwrap();
    assert_eq!(
        card.get("general.system_category"),
        Some(&Value::Text("sayc".into()))
    );
    assert!(card.is_on("major_openings.five_card_majors"));
    assert_eq!(
        card.get("major_openings.min_length_1st_2nd"),
        Some(&Value::Int(5))
    );
    // A 2/1 in SAYC is forcing for one round, not to game.
    assert_eq!(
        card.get("major_openings.two_over_one.play"),
        Some(&Value::Bool(false))
    );
}

#[test]
fn precision_card_selects_precision() {
    let text = fs::read_to_string(
        Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/bbsa/Precision.bbsa"),
    )
    .unwrap();
    let (card, _) = bbsa::import(&vocab(), &text, None).unwrap();
    assert_eq!(
        card.get("general.system_category"),
        Some(&Value::Text("precision".into()))
    );
    // ... and the card says in its own fields that the 1C is the strong,
    // artificial and forcing opening, so 2C is natural.
    assert!(card.is_on("general.forcing_opening_1c"));
    assert!(card.is_on("minor_openings.one_club.art_forcing"));
    assert_eq!(
        card.get("general.forcing_opening_2c"),
        Some(&Value::Bool(false))
    );
    assert!(card.is_on("major_openings.five_card_majors"));
}

#[test]
fn seed_card_loads_through_aliases_and_the_migration() {
    let text = fs::read_to_string(
        Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/21_intermediate_card.json"),
    )
    .unwrap();
    let (card, report) = Card::from_json(&vocab(), &text).unwrap();
    assert!(report.invalid.is_empty(), "{:?}", report.invalid);
    assert_eq!(card.metadata.name.as_deref(), Some("2/1 Intermediate"));
    // A saved 1.0 card: its renamed fields are read at their 2.0 paths.
    assert_eq!(report.migrated.as_deref(), Some("1.0"));
    assert!(card.is_on("notrump.jacoby_transfers.play"));
    assert!(card.is_on("notrump.texas.bid_4h"));
    assert!(card.is_on("major_openings.two_over_one.play"));
    assert!(card.is_on("slam.rkcb.play"));
    assert_eq!(
        card.get("slam.rkcb.style"),
        Some(&Value::Text("1430".into()))
    );
    assert!(card.is_on("slam.rkcb.queen_ask"));
    assert!(
        report.unknown.iter().all(|p| !p.contains("transfers.")),
        "{:?}",
        report.unknown
    );
    // `game_forcing` in the seed is `game_force` in the catalog.
    assert!(card.is_on("other_conventions.fourth_suit_forcing.game_force"));
    assert!(report
        .aliased
        .iter()
        .any(|(from, _)| from == "competitive.takeout_doubles.style"));

    // Saving and reloading keeps everything, including unknown leaves; the
    // saved card is 2.0 and needs no upgrade.
    let saved = card.to_json();
    assert_eq!(saved["schema_version"], "2.0");
    let (again, report) = Card::from_json(&vocab(), &card.to_json_string()).unwrap();
    assert_eq!(again, card);
    assert_eq!(report.migrated, None);
}

#[test]
fn minor_transfer_treatment_is_derived_from_bba_switches() {
    let style = |name: &str| {
        let text = fs::read_to_string(
            Path::new(env!("CARGO_MANIFEST_DIR")).join(format!("tests/fixtures/bbsa/{name}.bbsa")),
        )
        .unwrap();
        let (card, _) = bbsa::import(&vocab(), &text, None).unwrap();
        (
            card.get("notrump.minor_transfers.play").cloned(),
            card.get("notrump.minor_transfers.style").cloned(),
        )
    };
    let text = |s: &str| Some(Value::Text(s.into()));
    // 2S clubs and 3C diamonds: BBA's own treatment, `two_s_three_c`
    // (the pack's `bba` until 2026-12-08).
    assert_eq!(
        style("21GF-DEFAULT"),
        (Some(Value::Bool(true)), text("two_s_three_c"))
    );
    // 2NT clubs and 3C diamonds, 2S Minor Suit Stayman.
    assert_eq!(
        style("21GF-MSTandMSS"),
        (Some(Value::Bool(true)), text("two_nt_three_c"))
    );
    // Minor Suit Stayman over 1NT, or 3C Puppet Stayman: not modelled.
    assert_eq!(style("21GF-MSS"), (Some(Value::Bool(false)), None));
    assert_eq!(style("21GF-Puppet"), (Some(Value::Bool(false)), None));
    // The style defaults to relay; whether they are played at all is
    // the card's to say.
    assert_eq!(
        Card::new(&vocab()).effective("notrump.minor_transfers.style"),
        text("relay").as_ref()
    );
    assert_eq!(
        Card::new(&vocab()).effective("notrump.minor_transfers.play"),
        None
    );
}
