//! A convention card: metadata plus `path = value` settings.

use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};
use serde_json::{Map, Value as Json};

use crate::registry::Value;
use crate::{Error, Vocabulary};

pub(crate) const SCHEMA_VERSION: &str = crate::migrate::CARD_SCHEMA_VERSION;
const FORMAT: &str = "bridge_classroom";

/// The `schema` of Bridge-Classroom's card export: `{schema, name,
/// description, exportedAt, card_data}`, with the card in `card_data`.
pub const EXPORT_SCHEMA: &str = "bridge-classroom/card_data@v1";
const EXPORT_SCHEMA_FAMILY: &str = "bridge-classroom/card_data@";

/// Leaves the editor stores for its own use; kept, but not reported.
const EDITOR_METADATA_LEAVES: &[&str] = &["skill_path"];
const EDITOR_METADATA_TOP: &[&str] = &["conventions_list"];

/// Card name and description.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct CardMetadata {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub tags: Vec<String>,
    /// Anything else the editor stores in `metadata`.
    #[serde(flatten)]
    pub other: Map<String, Json>,
}

/// A convention on the card with no fixed field (ADR-0001 D5): its ID, when
/// it has one, and the text a person reads, which the PDF prints in the
/// section's free-text lines.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct OtherAgreement {
    /// A standard ID (`bidding_conventions/gerber`) or a namespaced one
    /// (`github.com/alice/bridge-ideas/relay-stayman`); plain free text
    /// has none.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub id: Option<String>,
    /// The card section it belongs to (`notrump`), for printing.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub section: Option<String>,
    pub text: String,
    /// Keys this version does not know, kept for the round trip.
    #[serde(flatten)]
    pub other: Map<String, Json>,
}

impl OtherAgreement {
    /// Whether `id` is namespaced: its first segment contains a `.`, as a
    /// domain does (ADR-0001 D1).
    pub fn is_namespaced(id: &str) -> bool {
        id.split('/')
            .next()
            .is_some_and(|first| first.contains('.'))
    }
}

/// A convention card, in the vocabulary it was made with: every read and
/// write resolves paths, aliases and defaults in that vocabulary.
#[derive(Debug, Clone, PartialEq)]
pub struct Card {
    vocab: Vocabulary,
    pub metadata: CardMetadata,
    /// Settings, by canonical path.
    values: BTreeMap<String, Value>,
    /// `.bbsa` keys with no card field yet, kept so export is lossless.
    pub bba_passthrough: BTreeMap<String, i64>,
    /// Conventions with no fixed field (ADR-0001 D5).
    pub other_agreements: Vec<OtherAgreement>,
    /// Leaves not in the registry, kept so a load/save round trip loses
    /// nothing the editor wrote.
    extra: BTreeMap<String, Json>,
    /// Schema 3 (a pack's vocabulary): what each convention's entry holds
    /// besides `play` and its known treatments (`text`, `from`, `for`,
    /// treatments this pack does not know), by ID; and whole entries for
    /// IDs the pack does not define.
    entries: BTreeMap<String, Map<String, Json>>,
    unknown_entries: BTreeMap<String, Json>,
    /// Values worked out from the rest of the card (a function's
    /// convention), by address. Kept current by every change.
    derived: BTreeMap<String, Value>,
    /// Conventions a stored schema 2 function setting names (`refresh`).
    named_by_setting: std::collections::BTreeSet<String>,
}

/// What happened while loading a card.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct LoadReport {
    /// `(old path, canonical path)` for each alias that was used.
    pub aliased: Vec<(String, String)>,
    /// Paths not in the registry (kept on the card as-is).
    pub unknown: Vec<String>,
    /// `(path, problem)` for values the registry rejected (kept as-is).
    pub invalid: Vec<(String, String)>,
    /// Keys starting with `_` (Bridge-Classroom's raw import records, such
    /// as `_bbo_raw`): not card settings. Kept as-is so a round trip loses
    /// nothing, never read, and not counted as unknown.
    pub ignored: Vec<String>,
    /// `(choice group, the fields on)` where more than one alternative of a
    /// choice group is on. Kept as loaded; a comparison or an editor should
    /// ask which one the partnership means.
    pub conflicts: Vec<(String, Vec<String>)>,
    /// The export wrapper the card came in (its `schema`,
    /// [`EXPORT_SCHEMA`]), when it was not bare `card_data`.
    pub wrapper: Option<String>,
    /// The schema version the card was saved in, when it was older than
    /// [`crate::migrate::CARD_SCHEMA_VERSION`] and so was upgraded on load
    /// (`spec/migrations/`): its renamed fields were read at their new paths.
    pub migrated: Option<String>,
}

impl LoadReport {
    pub fn is_clean(&self) -> bool {
        self.unknown.is_empty() && self.invalid.is_empty()
    }
}

/// What a convention reads as when a stored schema 2 setting names it.
static ON: Value = Value::Bool(true);

impl Card {
    /// An empty card in `vocab`.
    pub fn new(vocab: &Vocabulary) -> Card {
        Card {
            vocab: vocab.clone(),
            metadata: CardMetadata::default(),
            values: BTreeMap::new(),
            bba_passthrough: BTreeMap::new(),
            other_agreements: Vec::new(),
            extra: BTreeMap::new(),
            entries: BTreeMap::new(),
            unknown_entries: BTreeMap::new(),
            derived: BTreeMap::new(),
            named_by_setting: Default::default(),
        }
    }

    /// The vocabulary this card was made with.
    pub fn vocabulary(&self) -> &Vocabulary {
        &self.vocab
    }

    /// Whether the card plays the convention `id`: a yes/no field whose
    /// convention it is (its first `skill`) is on, an enum field holds an
    /// option the spec says plays it (`plays`: 2♥ meaning `weak` plays Weak
    /// Twos), or an `other_agreements` entry names it (ADR-0001 D5). Other
    /// fields (a range, the choice of defence to 1NT) are read by their own
    /// paths.
    pub fn names_convention(&self, id: &str) -> bool {
        if self.vocab.pack().is_some() && self.vocab.registry().get(id).is_some() {
            return self.is_on(id);
        }
        self.other_agreements
            .iter()
            .any(|a| a.id.as_deref() == Some(id))
            || self.vocab.registry().fields().iter().any(|f| {
                (f.skill.first().is_some_and(|s| s == id) && self.is_on(&f.path))
                    || matches!(self.effective(&f.path), Some(Value::Text(v))
                        if f.plays.get(v).is_some_and(|p| p == id))
            })
    }

    /// The stored value at `path` (canonical or alias), if set.
    pub fn get(&self, path: &str) -> Option<&Value> {
        let field = self.vocab.registry().get(path)?;
        if field.derived.is_some() {
            return self
                .values
                .get(&field.path)
                .or_else(|| self.derived.get(&field.path));
        }
        self.values.get(&field.path)
    }

    /// The stored value, or the registry default when unset. A treatment's
    /// default (a pack's vocabulary) applies only while the card plays its
    /// convention: a silent treatment of a convention the card does not
    /// play has no value, and a reader uses its own.
    pub fn effective(&self, path: &str) -> Option<&Value> {
        let field = self.vocab.registry().get(path)?;
        if field.derived.is_some() {
            return self
                .values
                .get(&field.path)
                .or_else(|| self.derived.get(&field.path));
        }
        // A convention a stored schema 2 setting names is played, whatever
        // its own switch says: the setting chose it.
        if self.named_by_setting.contains(&field.path) {
            return Some(&ON);
        }
        // A treatment means nothing while its convention is off: where the
        // card says it does not play the convention, the treatment reads as
        // unset, whatever it holds. (Silent on the convention, a treatment
        // the card sets still reads: the card is then taken to play it.)
        // A place (Lebensohl after a weak two, strong jump shifts at the
        // two level) is not gated: it is the switch itself, and one that
        // says no must read as no.
        if let Some(c) = &field.convention {
            let is_place = self
                .vocab
                .pack()
                .is_some_and(|p| p.stands_alone(&field.path));
            if !is_place
                && self.values.get(c) == Some(&Value::Bool(false))
                && !self.named_by_setting.contains(c)
            {
                return None;
            }
        }
        self.values
            .get(&field.path)
            .or_else(|| match &field.convention {
                Some(c) if !self.is_on(c) => None,
                _ => field.default.as_ref(),
            })
    }

    /// The parts of a function this card plays convention `id` for, when
    /// its entry limits them (`for`).
    pub fn limited_to(&self, id: &str) -> Option<Vec<String>> {
        let list = self.entries.get(id)?.get("for")?.as_array()?;
        Some(
            list.iter()
                .filter_map(|v| v.as_str().map(str::to_string))
                .collect(),
        )
    }

    /// What a convention's entry holds besides `play` and its treatments
    /// (`text`, `from`, `for`, and anything this pack does not know).
    pub fn entry_extras(&self, id: &str) -> Option<&Map<String, Json>> {
        self.entries.get(id)
    }

    /// Work out the derived values again. Every change calls this.
    fn refresh(&mut self) {
        let Some(pack) = self.vocab.pack() else {
            return;
        };
        let mut derived = BTreeMap::new();
        let mut named = std::collections::BTreeSet::new();
        for f in self.vocab.registry().fields() {
            let Some(d) = &f.derived else { continue };
            let on = |id: &str| matches!(self.values.get(id), Some(Value::Bool(true)));
            let limited = |id: &str| self.limited_to(id);
            let holds = |t: &str| matches!(self.values.get(t), Some(Value::Bool(true)));
            // A schema 2 setting stored on the card (a `.bbsa` import, a
            // change by its old path) says which convention fills the
            // part, as it did in schema 2: its option's convention;
            // `natural`, none; `other` or unset, whichever the entries say.
            if let crate::pack::Derived::FunctionId { function, part } = d {
                let word =
                    self.legacy_setting(function, part)
                        .and_then(|p| match self.values.get(&p) {
                            Some(Value::Text(w)) => Some(w.clone()),
                            _ => None,
                        });
                if let Some(word) = word {
                    let func = pack.function(function);
                    if let Some(id) = func.and_then(|f| f.option.get(&word)) {
                        derived.insert(f.path.clone(), Value::Text(id.clone()));
                        named.insert(id.clone());
                        continue;
                    }
                    // The setting is filled in and names no convention. A
                    // word that defers (`other`, `conventional`) leaves it
                    // to the entries; any other (`natural`) says none. Either
                    // way the card has spoken: where nothing fills the
                    // part it reads `none`, not a rule's default.
                    let none = Value::Text("none".into());
                    let v = if func.is_some_and(|f| f.defers.contains(&word)) {
                        crate::pack::derive(pack, d, &on, &limited, &holds).unwrap_or(none)
                    } else {
                        none
                    };
                    derived.insert(f.path.clone(), v);
                    continue;
                }
            }
            if let Some(v) = crate::pack::derive(pack, d, &on, &limited, &holds) {
                derived.insert(f.path.clone(), v);
            }
        }
        self.derived = derived;
        self.named_by_setting = named;
    }

    /// The schema 2 setting that chose the convention for a function's
    /// part, by its path.
    fn legacy_setting(&self, function: &str, part: &str) -> Option<String> {
        self.vocab
            .registry()
            .fields()
            .iter()
            .find_map(|f| match &f.derived {
                Some(crate::pack::Derived::FunctionOption {
                    function: g,
                    part: q,
                }) if g == function && q == part => Some(f.path.clone()),
                _ => None,
            })
    }

    /// Choose the convention that fills a function's part: `value` is its
    /// ID, or a schema 2 option word. The convention's entry is switched on
    /// for that part, and any other convention the card plays for the same
    /// part gives it up.
    fn set_function(&mut self, d: &crate::pack::Derived, value: &Value) -> Result<(), Error> {
        use crate::pack::Derived;
        let (function, part) = match d {
            Derived::FunctionId { function, part } | Derived::FunctionOption { function, part } => {
                (function.clone(), part.clone())
            }
        };
        let pack = self
            .vocab
            .pack()
            .expect("a derived field is a pack's")
            .clone();
        let f = pack
            .function(&function)
            .ok_or_else(|| Error::new(format!("unknown function {function}")))?;
        let Value::Text(v) = value else {
            return Err(Error::new("a function takes a convention's ID"));
        };
        let chosen: Option<String> = if f.implementers.iter().any(|(id, _)| id == v) {
            Some(v.clone())
        } else if let Some(id) = f.option.get(v) {
            Some(id.clone())
        } else if matches!(v.as_str(), "none" | "natural" | "other") {
            None
        } else {
            return Err(Error::new(format!(
                "{v}: not a convention that implements {function}"
            )));
        };
        let address = if part.is_empty() {
            function.clone()
        } else {
            format!("{function}.{part}")
        };
        if let Some(old) = self.legacy_setting(&function, &part) {
            self.values.remove(&old);
        }
        let every = f.addresses();
        for (id, own) in &f.implementers {
            // What this convention can fill: every part, or the ones its
            // definition names.
            let all: Vec<String> = if own.is_empty() {
                every.clone()
            } else {
                own.iter().map(|p| format!("{function}.{p}")).collect()
            };
            if Some(id) == chosen.as_ref() && !all.contains(&address) {
                return Err(Error::new(format!("{id} does not fill {address}")));
            }
            let on = matches!(self.values.get(id), Some(Value::Bool(true)));
            if Some(id) == chosen.as_ref() {
                let mut parts = if on {
                    self.limited_to(id).unwrap_or_else(|| all.clone())
                } else {
                    Vec::new()
                };
                if !parts.contains(&address) {
                    parts.push(address.clone());
                }
                self.values.insert(id.clone(), Value::Bool(true));
                self.limit(id, &parts, &all);
            } else if on {
                let parts: Vec<String> = self
                    .limited_to(id)
                    .unwrap_or_else(|| all.clone())
                    .into_iter()
                    .filter(|p| *p != address)
                    .collect();
                if parts.is_empty() {
                    self.values.insert(id.clone(), Value::Bool(false));
                    if let Some(e) = self.entries.get_mut(id) {
                        e.remove("for");
                    }
                } else {
                    self.limit(id, &parts, &all);
                }
            }
        }
        self.refresh();
        Ok(())
    }

    fn limit(&mut self, id: &str, parts: &[String], all: &[String]) {
        let e = self.entries.entry(id.to_string()).or_default();
        if all.iter().all(|p| parts.contains(p)) {
            e.remove("for");
        } else {
            let mut parts = parts.to_vec();
            parts.sort();
            e.insert(
                "for".into(),
                Json::Array(parts.into_iter().map(Json::String).collect()),
            );
        }
    }

    /// True when `path` is a bool field whose effective value is true.
    pub fn is_on(&self, path: &str) -> bool {
        matches!(self.effective(path), Some(Value::Bool(true)))
    }

    /// Set a value, checking it against the registry.
    pub fn set(&mut self, path: &str, value: Value) -> Result<(), Error> {
        let field = self
            .vocab
            .registry()
            .get(path)
            .ok_or_else(|| Error::new(format!("unknown card field {path}")))?;
        if let Some(d @ crate::pack::Derived::FunctionId { .. }) = field.derived.clone() {
            return self
                .set_function(&d, &value)
                .map_err(|e| Error::new(format!("{path}: {e}")));
        }
        let value = field
            .normalize(value)
            .map_err(|e| Error::new(format!("{path}: {e}")))?;
        // A place switched on, on a card that has not said whether it plays
        // the convention: it plays it, there. The other places it has not
        // mentioned are off, as they were while each place was its own
        // switch, instead of falling back on a default.
        let place = match (&value, self.vocab.pack()) {
            (Value::Bool(true), Some(pack)) => pack.place_of(&field.path),
            _ => None,
        };
        let path = field.path.clone();
        self.values.insert(path, value);
        if let Some((id, places)) = place {
            if let std::collections::btree_map::Entry::Vacant(slot) = self.values.entry(id) {
                slot.insert(Value::Bool(true));
                for p in places {
                    self.values.entry(p).or_insert(Value::Bool(false));
                }
            }
        }
        self.refresh();
        Ok(())
    }

    /// Apply a change written `path=value` (`general.style=bba`,
    /// `notrump.stayman.play=false`): `true`/`false` are booleans, whole
    /// numbers integers, anything else text. An enum or text field takes the
    /// value as written, so an option spelt with digits keeps its leading
    /// zeros (`slam.rkcb.style=0314`).
    pub fn apply_change(&mut self, change: &str) -> Result<(), Error> {
        let (path, value) = change
            .split_once('=')
            .ok_or_else(|| Error::new(format!("card change {change:?}: expected path=value")))?;
        let as_written = self.vocab.registry().get(path).is_some_and(|f| {
            matches!(
                f.kind,
                crate::registry::FieldKind::Enum | crate::registry::FieldKind::Text
            )
        });
        let value = match value {
            "true" => Value::Bool(true),
            "false" => Value::Bool(false),
            v if as_written => Value::Text(v.to_string()),
            v => v
                .parse::<i64>()
                .map(Value::Int)
                .unwrap_or_else(|_| Value::Text(v.to_string())),
        };
        self.set(path, value)
            .map_err(|e| Error::new(format!("card change {change:?}: {e}")))
    }

    pub fn unset(&mut self, path: &str) {
        if let Some(field) = self.vocab.registry().get(path) {
            self.values.remove(&field.path);
        }
        self.refresh();
    }

    /// All set values, by canonical path.
    pub fn values(&self) -> impl Iterator<Item = (&str, &Value)> {
        self.values.iter().map(|(k, v)| (k.as_str(), v))
    }

    /// What the JSON the card was loaded from held at `path` when that path
    /// is not a field of the vocabulary (an unknown leaf, kept as-is).
    pub fn unknown_value(&self, path: &str) -> Option<&Json> {
        self.extra.get(path)
    }

    /// Load a card in `vocab` from Bridge-Classroom's nested `card_data`
    /// JSON, bare or in the editor's export wrapper ([`EXPORT_SCHEMA`]:
    /// `{schema, name, description, exportedAt, card_data}`), whose `name`
    /// and `description` then become the card's. Keys starting with `_`
    /// (`_bbo_raw`, the raw record of a BBO import) are not settings: they
    /// are kept for the round trip and listed in [`LoadReport::ignored`].
    /// A card whose `schema_version` is missing or older than the current
    /// one is upgraded first ([`crate::migrate`], [`LoadReport::migrated`]).
    pub fn from_json(vocab: &Vocabulary, text: &str) -> Result<(Card, LoadReport), Error> {
        let json: Json = serde_json::from_str(text).map_err(|e| Error::new(e.to_string()))?;
        let Json::Object(mut top) = json else {
            return Err(Error::new("card JSON must be an object"));
        };
        let mut card = Card::new(vocab);
        let mut report = LoadReport::default();
        let mut wrapper_meta = (None, None);
        if top.get("card_data").is_some_and(Json::is_object) {
            let schema = top.get("schema").and_then(Json::as_str).unwrap_or_default();
            if !schema.is_empty() && schema != EXPORT_SCHEMA {
                return Err(Error::new(if schema.starts_with(EXPORT_SCHEMA_FAMILY) {
                    format!("{schema}: a newer Bridge-Classroom export than this reads ({EXPORT_SCHEMA})")
                } else {
                    format!(
                        "schema {schema:?}: not a Bridge-Classroom card export ({EXPORT_SCHEMA})"
                    )
                }));
            }
            report.wrapper = Some(EXPORT_SCHEMA.to_string());
            let text_of = |v: Option<&Json>| {
                v.and_then(Json::as_str)
                    .filter(|s| !s.trim().is_empty())
                    .map(str::to_string)
            };
            wrapper_meta = (text_of(top.get("name")), text_of(top.get("description")));
            let Some(Json::Object(inner)) = top.remove("card_data") else {
                unreachable!("checked above");
            };
            top = inner;
        }
        // A card saved in an older schema is read as the current one.
        let mut data = Json::Object(top);
        report.migrated = crate::migrate::upgrade(&mut data);
        let Json::Object(mut top) = data else {
            unreachable!("still an object");
        };
        if let Some(pack) = vocab.pack() {
            if crate::migrate::major(top.get("schema_version")) < 3 {
                let saved = top
                    .get("schema_version")
                    .and_then(Json::as_str)
                    .unwrap_or("2.0")
                    .to_string();
                pack.upgrade_to_3(&mut top, &crate::pack::Unset::from_env());
                report.migrated.get_or_insert(saved);
            }
            // Settings renamed or given another kind since schema 3.0
            if let Some(Json::Object(settings)) = top.get_mut("settings") {
                let renamed = crate::migrate::rename_leaves(settings, &pack.renames);
                if crate::migrate::retype_leaves(settings, &pack.retypes) || renamed {
                    let saved = top
                        .get("schema_version")
                        .and_then(Json::as_str)
                        .unwrap_or("3.0")
                        .to_string();
                    report.migrated.get_or_insert(saved);
                }
            }
            card.read_schema_3(top, &mut report)?;
            card.refresh();
            return Ok((card, report));
        }
        let mut leaves = Vec::new();
        for (key, value) in top {
            if key.starts_with('_') {
                report.ignored.push(key.clone());
                card.extra.insert(key, value);
                continue;
            }
            match key.as_str() {
                "schema_version" | "format" => {}
                "metadata" => {
                    card.metadata = serde_json::from_value(value)
                        .map_err(|e| Error::new(format!("metadata: {e}")))?;
                }
                "bba_passthrough" => {
                    card.bba_passthrough = serde_json::from_value(value)
                        .map_err(|e| Error::new(format!("bba_passthrough: {e}")))?;
                }
                "other_agreements" => match serde_json::from_value(value.clone()) {
                    Ok(list) => card.other_agreements = list,
                    Err(e) => {
                        report
                            .invalid
                            .push((key.clone(), format!("other_agreements: {e}")));
                        card.extra.insert(key, value);
                    }
                },
                k if EDITOR_METADATA_TOP.contains(&k) => {
                    card.extra.insert(key, value);
                }
                _ => flatten(&key, value, &mut leaves, &mut report.ignored),
            }
        }
        // The wrapper's name is the one the editor shows (its card list);
        // `metadata.name` inside may be older.
        let (name, description) = wrapper_meta;
        if name.is_some() {
            card.metadata.name = name;
        }
        if description.is_some() {
            card.metadata.description = description;
        }
        for (path, value) in leaves {
            if report.ignored.contains(&path) {
                card.extra.insert(path, value);
                continue;
            }
            let last = path.rsplit('.').next().unwrap_or_default();
            if EDITOR_METADATA_LEAVES.contains(&last) || value.is_null() {
                card.extra.insert(path, value);
                continue;
            }
            let Some(field) = vocab.registry().get(&path) else {
                report.unknown.push(path.clone());
                card.extra.insert(path, value);
                continue;
            };
            let checked = Value::from_json(&value)
                .ok_or_else(|| format!("unsupported JSON value {value}"))
                .and_then(|v| field.normalize(v));
            match checked {
                Ok(v) => {
                    if field.path != path {
                        report.aliased.push((path, field.path.clone()));
                    }
                    card.values.insert(field.path.clone(), v);
                }
                Err(problem) => {
                    report.invalid.push((path.clone(), problem));
                    card.extra.insert(path, value);
                }
            }
        }
        for (group, members) in vocab.registry().choices() {
            let on: Vec<String> = members
                .iter()
                .filter(|f| card.is_on(&f.path))
                .map(|f| f.path.clone())
                .collect();
            if on.len() > 1 {
                report.conflicts.push((group.to_string(), on));
            }
        }
        Ok((card, report))
    }

    /// Read schema 3 `card_data`: `conventions`, keyed by ID, and
    /// `settings`.
    fn read_schema_3(
        &mut self,
        top: Map<String, Json>,
        report: &mut LoadReport,
    ) -> Result<(), Error> {
        let vocab = self.vocab.clone();
        let mut leaves = Vec::new();
        for (key, value) in top {
            if key.starts_with('_') {
                report.ignored.push(key.clone());
                self.extra.insert(key, value);
                continue;
            }
            match key.as_str() {
                "schema_version" | "format" => {}
                "metadata" => {
                    self.metadata = serde_json::from_value(value)
                        .map_err(|e| Error::new(format!("metadata: {e}")))?;
                }
                "bba_passthrough" => {
                    self.bba_passthrough = serde_json::from_value(value)
                        .map_err(|e| Error::new(format!("bba_passthrough: {e}")))?;
                }
                "other_agreements" => match serde_json::from_value(value.clone()) {
                    Ok(list) => self.other_agreements = list,
                    Err(e) => {
                        report
                            .invalid
                            .push((key.clone(), format!("other_agreements: {e}")));
                        self.extra.insert(key, value);
                    }
                },
                "conventions" => {
                    let Json::Object(entries) = value else {
                        report
                            .invalid
                            .push((key.clone(), "conventions must be an object".into()));
                        self.extra.insert(key, value);
                        continue;
                    };
                    for (id, entry) in entries {
                        let (Some(_), Json::Object(entry)) = (vocab.registry().get(&id), &entry)
                        else {
                            report.unknown.push(id.clone());
                            self.unknown_entries.insert(id, entry);
                            continue;
                        };
                        let mut extras = Map::new();
                        let mut play = true;
                        for (k, v) in entry {
                            if k == "play" {
                                play = v.as_bool().unwrap_or(true);
                                continue;
                            }
                            let address = format!("{id}:{k}");
                            let field = match vocab.registry().get(&address) {
                                Some(f) if !crate::pack::RESERVED.contains(&k.as_str()) => f,
                                _ => {
                                    if !crate::pack::RESERVED.contains(&k.as_str())
                                        && k != "section"
                                    {
                                        report.unknown.push(address);
                                    }
                                    extras.insert(k.clone(), v.clone());
                                    continue;
                                }
                            };
                            if v.is_null() {
                                extras.insert(k.clone(), v.clone());
                                continue;
                            }
                            match Value::from_json(v)
                                .ok_or_else(|| format!("unsupported JSON value {v}"))
                                .and_then(|x| field.normalize(x))
                            {
                                Ok(x) => {
                                    self.values.insert(field.path.clone(), x);
                                }
                                Err(problem) => {
                                    report.invalid.push((address, problem));
                                    extras.insert(k.clone(), v.clone());
                                }
                            }
                        }
                        self.values.insert(id.clone(), Value::Bool(play));
                        if !extras.is_empty() {
                            self.entries.insert(id, extras);
                        }
                    }
                }
                "settings" => {
                    if let Json::Object(sections) = value {
                        for (k, v) in sections {
                            flatten(&k, v, &mut leaves, &mut report.ignored);
                        }
                    }
                }
                _ => {
                    self.extra.insert(key, value);
                }
            }
        }
        for (path, value) in leaves {
            if report.ignored.contains(&path) {
                self.extra.insert(path, value);
                continue;
            }
            let last = path.rsplit('.').next().unwrap_or_default();
            if EDITOR_METADATA_LEAVES.contains(&last) || value.is_null() {
                self.extra.insert(path, value);
                continue;
            }
            let field = match vocab.registry().get(&path) {
                // A setting, or the schema 2 setting that named a function's
                // convention: a card keeps that one when its wording named
                // none (`natural`, `conventional`).
                Some(f)
                    if (f.derived.is_none()
                        || matches!(
                            f.derived,
                            Some(crate::pack::Derived::FunctionOption { .. })
                        ))
                        && f.convention.is_none()
                        && !f.path.contains('/') =>
                {
                    f
                }
                _ => {
                    report.unknown.push(path.clone());
                    self.extra.insert(path, value);
                    continue;
                }
            };
            let checked = Value::from_json(&value)
                .ok_or_else(|| format!("unsupported JSON value {value}"))
                .and_then(|v| field.normalize(v));
            match checked {
                Ok(v) => {
                    if field.path != path {
                        report.aliased.push((path, field.path.clone()));
                    }
                    self.values.insert(field.path.clone(), v);
                }
                Err(problem) => {
                    report.invalid.push((path.clone(), problem));
                    self.extra.insert(path, value);
                }
            }
        }
        // Two conventions the card plays for the same part of a function.
        if let Some(pack) = vocab.pack() {
            for f in &pack.functions {
                for address in f.addresses() {
                    let part = address.strip_prefix(&format!("{}.", f.name)).unwrap_or("");
                    let on: Vec<String> = f
                        .implementers
                        .iter()
                        .filter(|(id, parts)| {
                            (parts.is_empty() || part.is_empty() || parts.iter().any(|p| p == part))
                                && matches!(self.values.get(id), Some(Value::Bool(true)))
                                && f.fills(id, part, &|t| {
                                    matches!(self.values.get(t), Some(Value::Bool(true)))
                                })
                                && self
                                    .limited_to(id)
                                    .is_none_or(|l| l.contains(&address) || l.contains(&f.name))
                        })
                        .map(|(id, _)| id.clone())
                        .collect();
                    if on.len() > 1 {
                        report.conflicts.push((address, on));
                    }
                }
            }
        }
        Ok(())
    }

    /// Write schema 3 `card_data`.
    fn to_json_schema_3(&self) -> Json {
        // A schema 2 function setting still stored (a `.bbsa` import) is
        // written as the entry of the convention it chose.
        let stored: Vec<(String, String)> = self
            .vocab
            .registry()
            .fields()
            .iter()
            .filter_map(|f| match &f.derived {
                Some(crate::pack::Derived::FunctionOption { function, part })
                    if self.values.contains_key(&f.path) =>
                {
                    Some(if part.is_empty() {
                        (f.path.clone(), function.clone())
                    } else {
                        (f.path.clone(), format!("{function}.{part}"))
                    })
                }
                _ => None,
            })
            .collect();
        if !stored.is_empty() {
            let mut folded = self.clone();
            for (_, address) in &stored {
                let chosen = match self.derived.get(address) {
                    Some(v) => v.clone(),
                    None => Value::Text("none".into()),
                };
                let _ = folded.set(address, chosen);
            }
            let mut json = folded.to_json_schema_3();
            // Wording that named no convention (`natural`, a name no option
            // covers) has no entry to live on: it stays the setting.
            for (path, address) in &stored {
                let function = address.split('.').next().unwrap_or(address);
                let names_one = match self.values.get(path) {
                    Some(Value::Text(w)) => self
                        .vocab
                        .pack()
                        .and_then(|p| p.function(function))
                        .is_some_and(|f| f.option.contains_key(w)),
                    _ => true,
                };
                if let (false, Some(v)) = (names_one, self.values.get(path)) {
                    write_path(&mut json["settings"], path, v.to_json());
                }
            }
            return json;
        }
        let mut top = Map::new();
        top.insert(
            "schema_version".into(),
            crate::pack::CARD_SCHEMA_VERSION.into(),
        );
        top.insert("format".into(), FORMAT.into());
        top.insert(
            "metadata".into(),
            serde_json::to_value(&self.metadata).expect("metadata serializes"),
        );
        let mut conventions: BTreeMap<String, Map<String, Json>> = BTreeMap::new();
        let mut settings = Json::Object(Map::new());
        for (path, value) in &self.values {
            if let Some((id, t)) = path.split_once(':') {
                conventions
                    .entry(id.to_string())
                    .or_default()
                    .insert(t.to_string(), value.to_json());
            } else if path.contains('/') {
                let e = conventions.entry(path.clone()).or_default();
                if *value == Value::Bool(false) {
                    e.insert("play".into(), Json::Bool(false));
                }
            } else {
                write_path(&mut settings, path, value.to_json());
            }
        }
        // A treatment set on a convention the card never switched: the
        // entry is played when a treatment is on or filled in, as a
        // migrated card's is, and is otherwise written as not played.
        for (id, entry) in conventions.iter_mut() {
            if !self.values.contains_key(id) {
                let filled = entry.values().any(|v| match v {
                    Json::Bool(b) => *b,
                    Json::String(s) => !s.trim().is_empty(),
                    Json::Null => false,
                    _ => true,
                });
                if !filled {
                    entry.insert("play".into(), Json::Bool(false));
                }
            }
        }
        for (id, extras) in &self.entries {
            let e = conventions.entry(id.clone()).or_default();
            for (k, v) in extras {
                e.insert(k.clone(), v.clone());
            }
        }
        let mut out = Map::new();
        for (id, mut e) in conventions {
            // `play` first, for a person reading the file.
            let mut ordered = Map::new();
            if let Some(p) = e.remove("play") {
                ordered.insert("play".into(), p);
            }
            ordered.extend(e);
            out.insert(id, Json::Object(ordered));
        }
        for (id, entry) in &self.unknown_entries {
            out.insert(id.clone(), entry.clone());
        }
        for (path, value) in &self.extra {
            if path.starts_with('_') || EDITOR_METADATA_TOP.contains(&path.as_str()) {
                top.insert(path.clone(), value.clone());
            } else {
                write_path(&mut settings, path, value.clone());
            }
        }
        top.insert("conventions".into(), Json::Object(out));
        top.insert("settings".into(), settings);
        if !self.bba_passthrough.is_empty() {
            top.insert(
                "bba_passthrough".into(),
                serde_json::to_value(&self.bba_passthrough).expect("map serializes"),
            );
        }
        if !self.other_agreements.is_empty() {
            top.insert(
                "other_agreements".into(),
                serde_json::to_value(&self.other_agreements).expect("list serializes"),
            );
        }
        Json::Object(top)
    }

    /// Write the card as nested `card_data` JSON: schema 3 for a card in a
    /// pack's vocabulary, schema 2 otherwise.
    pub fn to_json(&self) -> Json {
        if self.vocab.pack().is_some() {
            return self.to_json_schema_3();
        }
        let mut top = Map::new();
        top.insert("schema_version".into(), SCHEMA_VERSION.into());
        top.insert("format".into(), FORMAT.into());
        top.insert(
            "metadata".into(),
            serde_json::to_value(&self.metadata).expect("metadata serializes"),
        );
        let mut root = Json::Object(top);
        for (path, value) in &self.extra {
            write_path(&mut root, path, value.clone());
        }
        for (path, value) in &self.values {
            write_path(&mut root, path, value.to_json());
        }
        if !self.bba_passthrough.is_empty() {
            root["bba_passthrough"] =
                serde_json::to_value(&self.bba_passthrough).expect("map serializes");
        }
        if !self.other_agreements.is_empty() {
            root["other_agreements"] =
                serde_json::to_value(&self.other_agreements).expect("list serializes");
        }
        root
    }

    pub fn to_json_string(&self) -> String {
        serde_json::to_string_pretty(&self.to_json()).expect("card serializes")
    }

    /// Write the card in Bridge-Classroom's export wrapper
    /// ([`EXPORT_SCHEMA`]), as the editor's "Export content" writes it:
    /// `{schema, name, description, exportedAt, card_data}`. `exportedAt`
    /// (an ISO 8601 time) is written only when given.
    pub fn to_export_json(&self, exported_at: Option<&str>) -> Json {
        let mut top = Map::new();
        top.insert("schema".into(), EXPORT_SCHEMA.into());
        top.insert("name".into(), self.metadata.name.clone().into());
        top.insert(
            "description".into(),
            self.metadata.description.clone().into(),
        );
        if let Some(at) = exported_at {
            top.insert("exportedAt".into(), at.into());
        }
        top.insert("card_data".into(), self.to_json());
        Json::Object(top)
    }

    pub fn to_export_json_string(&self, exported_at: Option<&str>) -> String {
        serde_json::to_string_pretty(&self.to_export_json(exported_at)).expect("card serializes")
    }
}

/// Collect `(dotted path, leaf)` pairs; objects are walked, everything else
/// (including arrays) is a leaf. A key starting with `_` is not walked: it
/// comes out whole, and its path goes in `ignored`.
pub(crate) fn flatten(
    prefix: &str,
    value: Json,
    out: &mut Vec<(String, Json)>,
    ignored: &mut Vec<String>,
) {
    match value {
        Json::Object(map) => {
            for (k, v) in map {
                let path = format!("{prefix}.{k}");
                if k.starts_with('_') {
                    ignored.push(path.clone());
                    out.push((path, v));
                } else {
                    flatten(&path, v, out, ignored);
                }
            }
        }
        leaf => out.push((prefix.to_string(), leaf)),
    }
}

pub(crate) fn write_path(root: &mut Json, path: &str, value: Json) {
    let mut cur = root;
    let mut parts = path.split('.').peekable();
    while let Some(part) = parts.next() {
        if !cur.is_object() {
            *cur = Json::Object(Map::new());
        }
        let map = cur.as_object_mut().expect("just made an object");
        if parts.peek().is_none() {
            map.insert(part.to_string(), value);
            return;
        }
        cur = map.entry(part).or_insert_with(|| Json::Object(Map::new()));
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_change_keeps_an_enum_option_as_written() {
        let mut card = Card::new(crate::test_vocabulary());
        card.apply_change("slam.rkcb.style=0314").unwrap();
        assert_eq!(
            card.get("slam.rkcb.style"),
            Some(&Value::Text("0314".into()))
        );
        card.apply_change("slam.rkcb.style=1430").unwrap();
        assert_eq!(
            card.get("slam.rkcb.style"),
            Some(&Value::Text("1430".into()))
        );
        card.apply_change("notrump.one_nt.range_min=14").unwrap();
        assert_eq!(card.get("notrump.one_nt.range_min"), Some(&Value::Int(14)));
    }

    #[test]
    fn set_validates_and_resolves_aliases() {
        let mut card = Card::new(crate::test_vocabulary());
        card.set("other_conventions.gerber.play", Value::Bool(true))
            .unwrap();
        assert!(card.is_on("slam.gerber.play"));
        // A renamed field has no alias: cards move by schema version.
        assert!(card
            .set("slam.blackwood.rkcb_1430", Value::Bool(true))
            .is_err());
        assert!(card
            .set("notrump.one_nt.range_min", Value::Text("x".into()))
            .is_err());
        assert!(card.set("no.such.field", Value::Bool(true)).is_err());
    }

    #[test]
    fn effective_falls_back_to_default() {
        let card = Card::new(crate::test_vocabulary());
        assert_eq!(card.get("notrump.one_nt.range_max"), None);
        assert_eq!(
            card.effective("notrump.one_nt.range_max"),
            Some(&Value::Int(17))
        );
    }

    #[test]
    fn export_wrapper_is_unwrapped_and_underscore_keys_ignored() {
        let text = r#"{"schema": "bridge-classroom/card_data@v1", "name": "Pat and Sam",
                       "description": "Imported from BBO", "exportedAt": "2026-09-28T20:04:58.311Z",
                       "card_data": {"metadata": {"name": "old name"},
                                     "_bbo_raw": {"conventions": {"1NStayman": "y"}},
                                     "notrump": {"stayman": {"play": true, "_note": {"x": 1}}}}}"#;
        let (card, report) = Card::from_json(crate::test_vocabulary(), text).unwrap();
        assert_eq!(report.wrapper.as_deref(), Some(EXPORT_SCHEMA));
        assert_eq!(report.ignored, vec!["_bbo_raw", "notrump.stayman._note"]);
        assert!(report.is_clean(), "{report:?}");
        assert!(card.is_on("notrump.stayman.play"));
        assert_eq!(card.metadata.name.as_deref(), Some("Pat and Sam"));
        assert_eq!(
            card.metadata.description.as_deref(),
            Some("Imported from BBO")
        );
        // Written back out, the raw record is still there, and the wrapper
        // reads back as the same card.
        let bare = card.to_json();
        assert_eq!(bare["_bbo_raw"]["conventions"]["1NStayman"], "y");
        assert_eq!(bare["notrump"]["stayman"]["_note"]["x"], 1);
        let wrapped = card.to_export_json_string(Some("2026-09-28T00:00:00Z"));
        let (again, report) = Card::from_json(card.vocabulary(), &wrapped).unwrap();
        assert_eq!(card, again);
        assert_eq!(report.wrapper.as_deref(), Some(EXPORT_SCHEMA));
    }

    #[test]
    fn other_export_schemas_are_refused() {
        let v2 = r#"{"schema": "bridge-classroom/card_data@v2", "card_data": {}}"#;
        let e = Card::from_json(crate::test_vocabulary(), v2).unwrap_err();
        assert!(e.message.contains("newer"), "{e}");
        let other = r#"{"schema": "something/else", "card_data": {}}"#;
        assert!(Card::from_json(crate::test_vocabulary(), other).is_err());
    }

    #[test]
    fn two_alternatives_on_are_reported_not_refused() {
        let text = r#"{"carding": {"suits": {"standard_count": true, "upside_down_count": true}}}"#;
        let (card, report) = Card::from_json(crate::test_vocabulary(), text).unwrap();
        assert_eq!(
            report.conflicts,
            vec![(
                "carding.suits.count".to_string(),
                vec![
                    "carding.suits.standard_count".to_string(),
                    "carding.suits.upside_down_count".to_string()
                ]
            )]
        );
        assert!(card.is_on("carding.suits.standard_count"));
    }

    #[test]
    fn other_agreements_round_trip_and_name_conventions() {
        let text = r#"{"notrump": {"stayman": {"play": true}},
            "other_agreements": [
              {"id": "github.com/alice/bridge-ideas/relay-stayman", "section": "notrump",
               "text": "Relay Stayman", "since": "2026"},
              {"id": "bidding_conventions/grand_slam_force", "text": "GSF"},
              {"text": "Plain free text"}]}"#;
        let (card, report) = Card::from_json(crate::test_vocabulary(), text).unwrap();
        assert!(report.is_clean(), "{report:?}");
        assert_eq!(card.other_agreements.len(), 3);
        assert!(OtherAgreement::is_namespaced(
            card.other_agreements[0].id.as_deref().unwrap()
        ));
        assert!(!OtherAgreement::is_namespaced("bidding_conventions/gerber"));
        // A fixed field, and an entry with no field, both name their convention.
        assert!(card.names_convention("bidding_conventions/stayman"));
        assert!(card.names_convention("bidding_conventions/grand_slam_force"));
        assert!(!card.names_convention("bidding_conventions/smolen"));
        // Keys this version does not know survive the round trip.
        let json = card.to_json();
        assert_eq!(json["other_agreements"][0]["since"], "2026");
        let (again, _) = Card::from_json(card.vocabulary(), &card.to_json_string()).unwrap();
        assert_eq!(card, again);
        // A malformed list is kept as it was and reported.
        let (bad, report) = Card::from_json(
            crate::test_vocabulary(),
            r#"{"other_agreements": [{"id": 3}]}"#,
        )
        .unwrap();
        assert_eq!(report.invalid.len(), 1);
        assert!(bad.to_json()["other_agreements"].is_array());
    }

    #[test]
    fn a_lead_choice_may_name_several_cards() {
        // The A or the K from AKx; a card out of the holding is reported
        let text = r#"{"leads": {"vs_suits": {"honors": {"lead_choice_akx": [1, 2], "lead_choice_kqx": [1, 4]}}}}"#;
        let (card, report) = Card::from_json(crate::test_vocabulary(), text).unwrap();
        assert_eq!(
            card.get("leads.vs_suits.honors.lead_choice_akx"),
            Some(&Value::Ints(vec![1, 2]))
        );
        assert_eq!(report.invalid.len(), 1);
        assert_eq!(
            card.to_json()["leads"]["vs_suits"]["honors"]["lead_choice_akx"],
            serde_json::json!([1, 2])
        );
        // A field without `many` holds one number
        let (_, report) = Card::from_json(
            crate::test_vocabulary(),
            r#"{"notrump": {"one_nt": {"range_min": [15, 16]}}}"#,
        )
        .unwrap();
        assert_eq!(report.invalid.len(), 1);
    }

    #[test]
    fn json_round_trip_keeps_unknown_leaves() {
        let text = r#"{"notrump": {"stayman": {"play": true, "mystery": 3}},
                       "metadata": {"name": "Test"}}"#;
        let (card, report) = Card::from_json(crate::test_vocabulary(), text).unwrap();
        assert_eq!(report.unknown, vec!["notrump.stayman.mystery".to_string()]);
        let (again, _) = Card::from_json(card.vocabulary(), &card.to_json_string()).unwrap();
        assert_eq!(card, again);
    }

    #[test]
    fn an_enum_option_can_play_a_convention() {
        // 2♥ meaning "weak" plays Weak Twos (`plays` in fields.toml).
        let weak = r#"{"two_level": {"two_hearts": {"meaning": "weak"}}}"#;
        let (card, _) = Card::from_json(crate::test_vocabulary(), weak).unwrap();
        assert!(card.names_convention("bidding_conventions/weak_2s"));
        let strong = r#"{"two_level": {"two_hearts": {"meaning": "strong"}}}"#;
        let (card, _) = Card::from_json(crate::test_vocabulary(), strong).unwrap();
        assert!(!card.names_convention("bidding_conventions/weak_2s"));
    }
}
