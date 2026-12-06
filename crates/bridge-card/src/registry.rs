//! The field registry: every setting a card can hold, from the rules'
//! `card/fields.toml` (see [`crate::Vocabulary`]).

use std::collections::{BTreeMap, HashMap};
use std::fmt;

use serde::{Deserialize, Serialize};

use crate::Error;

/// The type of a card field.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum FieldKind {
    Bool,
    Int,
    Enum,
    Text,
}

/// A value stored on a card. Enum values are stored as `Text`; `Ints` is
/// a list for an int field that allows one (`many`: the cards led from a
/// holding, the A or the K from AKx).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(untagged)]
pub enum Value {
    Bool(bool),
    Int(i64),
    Text(String),
    Ints(Vec<i64>),
}

impl fmt::Display for Value {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Value::Bool(b) => write!(f, "{b}"),
            Value::Int(i) => write!(f, "{i}"),
            Value::Text(s) => write!(f, "{s:?}"),
            Value::Ints(v) => write!(f, "{v:?}"),
        }
    }
}

impl Value {
    pub(crate) fn from_json(v: &serde_json::Value) -> Option<Value> {
        match v {
            serde_json::Value::Bool(b) => Some(Value::Bool(*b)),
            serde_json::Value::Number(n) => n.as_i64().map(Value::Int),
            serde_json::Value::String(s) => Some(Value::Text(s.clone())),
            serde_json::Value::Array(a) => a
                .iter()
                .map(serde_json::Value::as_i64)
                .collect::<Option<Vec<_>>>()
                .map(Value::Ints),
            _ => None,
        }
    }

    pub(crate) fn to_json(&self) -> serde_json::Value {
        match self {
            Value::Bool(b) => (*b).into(),
            Value::Int(i) => (*i).into(),
            Value::Text(s) => s.clone().into(),
            Value::Ints(v) => v.clone().into(),
        }
    }

    pub(crate) fn from_toml(v: &toml::Value) -> Option<Value> {
        match v {
            toml::Value::Boolean(b) => Some(Value::Bool(*b)),
            toml::Value::Integer(i) => Some(Value::Int(*i)),
            toml::Value::String(s) => Some(Value::Text(s.clone())),
            _ => None,
        }
    }
}

/// One card field.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FieldDef {
    /// Full dotted path, e.g. `notrump.one_nt.range_min`.
    #[serde(skip_deserializing)]
    pub path: String,
    pub kind: FieldKind,
    pub label: String,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub options: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub min: Option<i64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub max: Option<i64>,
    /// For an int: the value may also be a list of them, each in bounds
    /// (the cards a partnership leads from a holding, when it leads
    /// either: `[1, 2]`, the A or the K from AKx).
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub many: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub default: Option<Value>,
    /// Older paths that load into this field.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub aliases: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub desc: Option<String>,
    /// Free text written for people (a card's write-in lines: notes,
    /// descriptions), not an agreement a rule could read. `rbb card
    /// coverage` counts it with carding, leads and notes.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub note: bool,
    /// Other spellings of an enum option, as another tool writes them
    /// (Bridge-Classroom's "Hamilton" for `cappelletti`). An enum value
    /// also matches an option or alias ignoring case, spaces and hyphens
    /// ("Multi-Landy" is `multi_landy`). Loading stores the option.
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub value_aliases: BTreeMap<String, String>,
    /// The teaching skills this field's convention is taught under
    /// (Bridge-Classroom's SkillPath, `bidding_conventions/stayman`):
    /// `skill = "..."` or a list in `fields.toml`. The first is the
    /// convention the field belongs to (ADR-0001). The known IDs are
    /// `spec/conventions/` ([`crate::Skills`]).
    #[serde(
        default,
        deserialize_with = "one_or_many",
        skip_serializing_if = "Vec::is_empty"
    )]
    pub skill: Vec<String>,
    /// How hard the agreement is to learn, 1-10. An extension of a
    /// convention (Stayman's slam sequences) has a higher level than the
    /// convention's own, which is the lowest of its fields'.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub level: Option<u8>,
    /// A choice group: yes/no fields with the same `choice` are
    /// alternatives, at most one of them on (standard or upside-down count;
    /// weak, mixed or invitational jump raises). A comparison shows the
    /// group as one agreement, and a card's difficulty counts it once.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub choice: Option<String>,
    /// For an enum: options that play a convention, `{ option: ID }` (2♥
    /// meaning `weak` plays Weak Twos). [`crate::Card::names_convention`]
    /// counts them as it counts a yes/no field that is on.
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub plays: BTreeMap<String, String>,
    /// For text: the value is a bid, the highest the agreement applies
    /// through (negative doubles through 4♥). Loading writes a bid the
    /// card's way ("4h" is "4♥", "3nt" "3NT"); text that is not a bid is
    /// kept as written.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub bid: bool,
    /// In a pack's vocabulary: the convention this treatment belongs to.
    /// Its `default` then applies only while the card plays that
    /// convention ([`crate::Card::effective`]).
    #[serde(skip)]
    pub convention: Option<String>,
    /// In a pack's vocabulary: a field worked out from the rest of the
    /// card (the convention that fills a function), never stored.
    #[serde(skip)]
    pub derived: Option<crate::pack::Derived>,
}

/// A string or a list of strings.
fn one_or_many<'de, D: serde::Deserializer<'de>>(d: D) -> Result<Vec<String>, D::Error> {
    #[derive(Deserialize)]
    #[serde(untagged)]
    enum OneOrMany {
        One(String),
        Many(Vec<String>),
    }
    Ok(match OneOrMany::deserialize(d)? {
        OneOrMany::One(s) => vec![s],
        OneOrMany::Many(v) => v,
    })
}

/// An enum spelling folded for matching: lower case, with spaces and
/// hyphens as underscores.
fn fold(s: &str) -> String {
    s.trim()
        .chars()
        .map(|c| match c {
            ' ' | '-' => '_',
            c => c.to_ascii_lowercase(),
        })
        .collect()
}

/// `s` as one bid written the card's way ("4♥", "3NT"), or `None`: "4h",
/// "4H", "4 ♥", "!4H" and "3nt" are bids; "4♥ unless vulnerable" is not.
fn bid_of(s: &str) -> Option<String> {
    let t: String = s
        .chars()
        .filter(|c| !c.is_whitespace() && *c != '!')
        .collect();
    let mut chars = t.chars();
    let level = chars.next().filter(|c| ('1'..='7').contains(c))?;
    let strain = match chars.as_str().to_uppercase().as_str() {
        "C" | "♣" => "♣",
        "D" | "♦" | "♢" => "♦",
        "H" | "♥" | "♡" => "♥",
        "S" | "♠" => "♠",
        "N" | "NT" => "NT",
        _ => return None,
    };
    Some(format!("{level}{strain}"))
}

impl FieldDef {
    /// Check `value` against this field, converting where the meaning is
    /// unambiguous (an integer for an enum whose options are digits; a
    /// whole number written as text for an int field, as cards saved before
    /// schema 3.2 hold the minimum suit lengths).
    pub fn normalize(&self, value: Value) -> Result<Value, String> {
        match (self.kind, value) {
            (FieldKind::Bool, v @ Value::Bool(_)) => Ok(v),
            (FieldKind::Int, Value::Int(i)) => {
                if self.min.is_some_and(|m| i < m) || self.max.is_some_and(|m| i > m) {
                    Err(format!("{i} is outside {:?}..{:?}", self.min, self.max))
                } else {
                    Ok(Value::Int(i))
                }
            }
            (FieldKind::Int, Value::Text(s)) if s.trim().parse::<i64>().is_ok() => {
                self.normalize(Value::Int(s.trim().parse().expect("checked")))
            }
            (FieldKind::Int, Value::Ints(v)) if self.many => {
                for &i in &v {
                    self.normalize(Value::Int(i))?;
                }
                Ok(Value::Ints(v))
            }
            (FieldKind::Enum, Value::Int(i)) => self.normalize(Value::Text(i.to_string())),
            (FieldKind::Enum, Value::Text(s)) => {
                if self.options.contains(&s) {
                    return Ok(Value::Text(s));
                }
                if let Some(o) = self.value_aliases.get(&s) {
                    return Ok(Value::Text(o.clone()));
                }
                let f = fold(&s);
                if let Some(o) = self.options.iter().find(|o| fold(o) == f) {
                    return Ok(Value::Text(o.clone()));
                }
                if let Some((_, o)) = self.value_aliases.iter().find(|(a, _)| fold(a) == f) {
                    return Ok(Value::Text(o.clone()));
                }
                Err(format!("{s:?} is not one of {:?}", self.options))
            }
            (FieldKind::Text, Value::Text(s)) if self.bid => {
                Ok(Value::Text(bid_of(&s).unwrap_or(s)))
            }
            (FieldKind::Text, v @ Value::Text(_)) => Ok(v),
            (kind, v) => Err(format!("expected {kind:?}, found {v}")),
        }
    }
}

/// All card fields, in declaration order.
#[derive(Clone, Debug)]
pub struct Registry {
    fields: Vec<FieldDef>,
    /// Canonical paths and aliases, to an index into `fields`.
    index: HashMap<String, usize>,
}

impl Registry {
    /// Parse a registry in the `fields.toml` format.
    pub fn parse(text: &str) -> Result<Registry, Error> {
        let table: toml::Table = toml::from_str(text).map_err(|e| Error::toml(&e, text))?;
        let mut fields = Vec::new();
        let mut index = HashMap::new();
        for (section, entries) in table {
            let entries = entries
                .as_table()
                .ok_or_else(|| Error::new(format!("[{section}] is not a table")))?;
            for (key, def) in entries {
                let path = format!("{section}.{key}");
                let mut field: FieldDef = def
                    .clone()
                    .try_into()
                    .map_err(|e| Error::new(format!("{path}: {e}")))?;
                field.path = path.clone();
                if let Some(d) = field.default.take() {
                    field.default = Some(
                        field
                            .normalize(d)
                            .map_err(|e| Error::new(format!("{path} default: {e}")))?,
                    );
                }
                if field.kind == FieldKind::Enum && field.options.is_empty() {
                    return Err(Error::new(format!("{path}: enum without options")));
                }
                for (alias, option) in &field.value_aliases {
                    if field.kind != FieldKind::Enum || !field.options.contains(option) {
                        return Err(Error::new(format!(
                            "{path}: value alias {alias:?} names {option:?}, which is not an option"
                        )));
                    }
                }
                for skill in &field.skill {
                    if !crate::skills::is_skill_path(skill) {
                        return Err(Error::new(format!(
                            "{path}: skill {skill:?} is not a skill path (category/name, lower case)"
                        )));
                    }
                }
                if field.level.is_some_and(|l| !(1..=10).contains(&l)) {
                    return Err(Error::new(format!("{path}: level must be 1 to 10")));
                }
                if field.choice.is_some() && field.kind != FieldKind::Bool {
                    return Err(Error::new(format!(
                        "{path}: only a yes/no field can be in a choice group"
                    )));
                }
                for name in std::iter::once(&path).chain(&field.aliases) {
                    if index.insert(name.clone(), fields.len()).is_some() {
                        return Err(Error::new(format!("{name} is declared twice")));
                    }
                }
                fields.push(field);
            }
        }
        let registry = Registry { fields, index };
        for (group, members) in registry.choices() {
            if members.len() < 2 {
                return Err(Error::new(format!(
                    "choice group {group:?} has one field ({}): a choice needs two",
                    members[0].path
                )));
            }
        }
        Ok(registry)
    }

    /// A registry of fields already built (a pack's, named by address).
    /// Each field's default is checked against it; a name declared twice is
    /// an error.
    pub fn from_fields(mut fields: Vec<FieldDef>) -> Result<Registry, Error> {
        let mut index = HashMap::new();
        for (i, field) in fields.iter_mut().enumerate() {
            let path = field.path.clone();
            if let Some(d) = field.default.take() {
                field.default = Some(
                    field
                        .normalize(d)
                        .map_err(|e| Error::new(format!("{path} default: {e}")))?,
                );
            }
            if field.kind == FieldKind::Enum && field.options.is_empty() {
                return Err(Error::new(format!("{path}: enum without options")));
            }
            for name in std::iter::once(&path).chain(&field.aliases) {
                if index.insert(name.clone(), i).is_some() {
                    return Err(Error::new(format!("{name} is declared twice")));
                }
            }
        }
        Ok(Registry { fields, index })
    }

    /// Look up a field by canonical path or alias.
    pub fn get(&self, path: &str) -> Option<&FieldDef> {
        self.index.get(path).map(|&i| &self.fields[i])
    }

    /// All fields, in declaration order.
    pub fn fields(&self) -> &[FieldDef] {
        &self.fields
    }

    /// The choice groups: each group's fields, in declaration order.
    pub fn choices(&self) -> BTreeMap<&str, Vec<&FieldDef>> {
        let mut groups: BTreeMap<&str, Vec<&FieldDef>> = BTreeMap::new();
        for f in &self.fields {
            if let Some(c) = &f.choice {
                groups.entry(c.as_str()).or_default().push(f);
            }
        }
        groups
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn registry() -> &'static Registry {
        crate::test_vocabulary().registry()
    }

    #[test]
    fn registry_loads() {
        let r = registry();
        assert!(r.fields().len() > 250);
        let f = r.get("notrump.one_nt.range_min").unwrap();
        assert_eq!(f.kind, FieldKind::Int);
        assert_eq!(f.default, Some(Value::Int(15)));
    }

    #[test]
    fn choice_groups_need_two_yes_no_fields() {
        let ok = Registry::parse(
            "[s]\n\"a\" = { kind = \"bool\", label = \"A\", choice = \"s.g\" }\n\
             \"b\" = { kind = \"bool\", label = \"B\", choice = \"s.g\" }\n",
        )
        .unwrap();
        assert_eq!(ok.choices()["s.g"].len(), 2);
        let one = "[s]\n\"a\" = { kind = \"bool\", label = \"A\", choice = \"s.g\" }\n";
        assert!(Registry::parse(one).is_err());
        let text = "[s]\n\"a\" = { kind = \"text\", label = \"A\", choice = \"s.g\" }\n\
                    \"b\" = { kind = \"bool\", label = \"B\", choice = \"s.g\" }\n";
        assert!(Registry::parse(text).is_err());
        assert!(registry().choices().contains_key("carding.suits.count"));
    }

    #[test]
    fn enum_values_match_aliases_and_other_spellings() {
        let f = registry().get("competitive.vs_1nt_strong.system").unwrap();
        let t = |s: &str| f.normalize(Value::Text(s.into()));
        let v = |s: &str| Ok(Value::Text(s.into()));
        assert_eq!(t("meckwell"), v("meckwell"));
        assert_eq!(t("Meckwell"), v("meckwell"));
        assert_eq!(t("Multi-Landy"), v("multi_landy"));
        assert_eq!(t("DONT"), v("dont"));
        assert_eq!(t("Modified Cappelletti"), v("modified_cappelletti"));
        assert_eq!(t("Hamilton"), v("cappelletti"));
        assert_eq!(t("Strong - Suction"), v("suction"));
        assert_eq!(t("Weak (Cappelletti)"), v("cappelletti"));
        assert!(t("Astro").is_err());
        // The older path still loads into the field.
        let old = registry()
            .get("competitive.defense_vs_strong_nt.convention")
            .unwrap();
        assert_eq!(old.path, "competitive.vs_1nt_strong.system");
    }

    #[test]
    fn fields_name_their_teaching_skills() {
        let r = Registry::parse(concat!(
            "[notrump]\n",
            r#""stayman.play" = { kind = "bool", label = "Stayman", skill = "bidding_conventions/stayman" }"#,
            "\n",
            r#""smolen.play" = { kind = "bool", label = "Smolen", skill = ["bidding_conventions/smolen", "bidding_conventions/stayman"] }"#,
            "\n",
            r#""x" = { kind = "bool", label = "X" }"#,
            "\n",
        ))
        .unwrap();
        assert_eq!(
            r.get("notrump.stayman.play").unwrap().skill,
            ["bidding_conventions/stayman"]
        );
        assert_eq!(r.get("notrump.smolen.play").unwrap().skill.len(), 2);
        assert!(r.get("notrump.x").unwrap().skill.is_empty());
        let bad = Registry::parse(concat!(
            "[notrump]\n",
            r#""stayman.play" = { kind = "bool", label = "S", skill = "Stayman" }"#,
        ))
        .unwrap_err();
        assert!(bad.message.contains("not a skill path"), "{bad}");
        let bad = Registry::parse(concat!(
            "[notrump]\n",
            r#""stayman.play" = { kind = "bool", label = "S", skill = 3 }"#,
        ));
        assert!(bad.is_err());
        // This repository's fields carry them.
        assert_eq!(
            registry().get("notrump.stayman.play").unwrap().skill,
            ["bidding_conventions/stayman"]
        );
    }

    #[test]
    fn aliases_resolve_to_canonical_field() {
        let f = registry().get("other_conventions.gerber.play").unwrap();
        assert_eq!(f.path, "slam.gerber.play");
    }

    #[test]
    fn normalize_checks_kind_bounds_and_options() {
        let r = registry();
        let range = r.get("notrump.one_nt.range_min").unwrap();
        assert!(range.normalize(Value::Int(40)).is_err());
        assert!(range.normalize(Value::Bool(true)).is_err());
        // An int field since card schema 3.2. It reads a whole number
        // written as text, as cards saved before then hold the lengths.
        let len = r.get("minor_openings.one_diamond.min_length").unwrap();
        assert_eq!(len.normalize(Value::Int(4)), Ok(Value::Int(4)));
        assert_eq!(len.normalize(Value::Text("4".into())), Ok(Value::Int(4)));
        assert!(len.normalize(Value::Text("7".into())).is_err());
        // Any int field: spaces around the digits, and its bounds, hold.
        let len = r.get("two_level.two_hearts.min_length").unwrap();
        assert_eq!(len.normalize(Value::Text("6".into())), Ok(Value::Int(6)));
        assert_eq!(len.normalize(Value::Text(" 5 ".into())), Ok(Value::Int(5)));
        assert!(len.normalize(Value::Text("9".into())).is_err());
        assert!(len.normalize(Value::Text("six".into())).is_err());
    }

    #[test]
    fn a_bid_field_reads_a_bid_and_keeps_other_text() {
        let f = registry().get("doubles.negative.through").unwrap();
        assert!(f.bid);
        for (typed, read) in [
            ("4h", "4♥"),
            ("4 ♥", "4♥"),
            ("!4S", "4♠"),
            ("3nt", "3NT"),
            ("2♦", "2♦"),
        ] {
            assert_eq!(
                f.normalize(Value::Text(typed.into())),
                Ok(Value::Text(read.into())),
                "{typed}"
            );
        }
        let words = Value::Text("4♥ unless vulnerable".into());
        assert_eq!(f.normalize(words.clone()), Ok(words));
    }
}
