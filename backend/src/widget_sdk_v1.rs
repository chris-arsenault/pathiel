//! Pinned v1 Widget SDK contract tables shared by the Rust compiler and MCP guides.
//! Unit tests enforce 1-to-1 parity with `frontend/src/widgetRuntime/sdk-v1.d.ts`.

pub const WIDGET_SDK_V1_DTS: &str = include_str!("../../frontend/src/widgetRuntime/sdk-v1.d.ts");

pub const WIDGET_VALUE_EXPORTS: &[&str] = &[
    "Button",
    "Callout",
    "Controls",
    "MathText",
    "Metric",
    "MetricRow",
    "NumberInput",
    "Panel",
    "Plot2D",
    "Prediction",
    "Select",
    "Slider",
    "Toggle",
    "clamp",
    "formatNumber",
    "klDivergence",
    "linspace",
    "mean",
    "range",
    "softmax",
    "sum",
    "useWidgetState",
];

pub const WIDGET_TYPE_EXPORTS: &[&str] = &[
    "ButtonProps",
    "CalloutProps",
    "ControlsProps",
    "MathTextProps",
    "MetricProps",
    "MetricRowProps",
    "NumberInputProps",
    "PanelProps",
    "Plot2DProps",
    "PlotGuide",
    "PlotMarker",
    "PlotPoint",
    "PlotSeries",
    "PredictionOption",
    "PredictionProps",
    "SelectOption",
    "SelectProps",
    "SliderProps",
    "ToggleProps",
    "WidgetEntryProps",
];

pub const REACT_VALUE_EXPORTS: &[&str] = &[
    "Children",
    "Fragment",
    "cloneElement",
    "createContext",
    "createElement",
    "forwardRef",
    "isValidElement",
    "memo",
    "useCallback",
    "useContext",
    "useEffect",
    "useId",
    "useMemo",
    "useReducer",
    "useRef",
    "useState",
];

#[derive(Debug, Clone, Copy)]
pub enum PropExpectation {
    Number,
    Boolean,
    String,
    Array,
    DomainPair,
    Enum(&'static [&'static str]),
}

#[derive(Debug, Clone, Copy)]
pub struct ComponentSpec {
    pub name: &'static str,
    pub required: &'static [&'static str],
    pub allowed: &'static [&'static str],
    pub prop_kinds: &'static [(&'static str, PropExpectation)],
}

#[derive(Debug, Clone, Copy)]
pub struct FnAritySpec {
    pub name: &'static str,
    pub min_args: usize,
    pub max_args: usize,
    pub signature: &'static str,
}

const BUTTON_VARIANTS: &[&str] = &["primary", "secondary"];
const METRIC_TONES: &[&str] = &["default", "ink", "ok", "alert"];
const CALLOUT_TONES: &[&str] = &["info", "ok", "warn"];

pub const COMPONENT_SPECS: &[ComponentSpec] = &[
    ComponentSpec {
        name: "Panel",
        required: &[],
        allowed: &["title", "subtitle"],
        prop_kinds: &[
            ("title", PropExpectation::String),
            ("subtitle", PropExpectation::String),
        ],
    },
    ComponentSpec {
        name: "Controls",
        required: &[],
        allowed: &[],
        prop_kinds: &[],
    },
    ComponentSpec {
        name: "Slider",
        required: &["label", "min", "max", "value", "onChange"],
        allowed: &[
            "label",
            "min",
            "max",
            "step",
            "value",
            "onChange",
            "unit",
            "formatValue",
        ],
        prop_kinds: &[
            ("label", PropExpectation::String),
            ("min", PropExpectation::Number),
            ("max", PropExpectation::Number),
            ("step", PropExpectation::Number),
            ("value", PropExpectation::Number),
            ("unit", PropExpectation::String),
        ],
    },
    ComponentSpec {
        name: "NumberInput",
        required: &["label", "value", "onChange"],
        allowed: &["label", "value", "onChange", "min", "max", "step"],
        prop_kinds: &[
            ("label", PropExpectation::String),
            ("value", PropExpectation::Number),
            ("min", PropExpectation::Number),
            ("max", PropExpectation::Number),
            ("step", PropExpectation::Number),
        ],
    },
    ComponentSpec {
        name: "Select",
        required: &["label", "value", "options", "onChange"],
        allowed: &["label", "value", "options", "onChange"],
        prop_kinds: &[
            ("label", PropExpectation::String),
            ("value", PropExpectation::String),
            ("options", PropExpectation::Array),
        ],
    },
    ComponentSpec {
        name: "Toggle",
        required: &["label", "checked", "onChange"],
        allowed: &["label", "checked", "onChange"],
        prop_kinds: &[
            ("label", PropExpectation::String),
            ("checked", PropExpectation::Boolean),
        ],
    },
    ComponentSpec {
        name: "Button",
        required: &[],
        allowed: &["variant", "disabled", "onClick"],
        prop_kinds: &[
            ("variant", PropExpectation::Enum(BUTTON_VARIANTS)),
            ("disabled", PropExpectation::Boolean),
        ],
    },
    ComponentSpec {
        name: "MetricRow",
        required: &[],
        allowed: &[],
        prop_kinds: &[],
    },
    ComponentSpec {
        name: "Metric",
        required: &["label", "value"],
        allowed: &["label", "value", "tone", "detail"],
        prop_kinds: &[
            ("label", PropExpectation::String),
            ("tone", PropExpectation::Enum(METRIC_TONES)),
            ("detail", PropExpectation::String),
        ],
    },
    ComponentSpec {
        name: "Callout",
        required: &[],
        allowed: &["title", "tone"],
        prop_kinds: &[
            ("title", PropExpectation::String),
            ("tone", PropExpectation::Enum(CALLOUT_TONES)),
        ],
    },
    ComponentSpec {
        name: "Prediction",
        required: &["prompt", "options", "selected", "onSelect"],
        allowed: &[
            "prompt", "options", "selected", "onSelect", "reveal", "feedback",
        ],
        prop_kinds: &[
            ("prompt", PropExpectation::String),
            ("options", PropExpectation::Array),
            ("reveal", PropExpectation::Boolean),
        ],
    },
    ComponentSpec {
        name: "MathText",
        required: &["math"],
        allowed: &["math", "display"],
        prop_kinds: &[
            ("math", PropExpectation::String),
            ("display", PropExpectation::Boolean),
        ],
    },
    ComponentSpec {
        name: "Plot2D",
        required: &["series"],
        allowed: &[
            "series", "xDomain", "yDomain", "xLabel", "yLabel", "xLines", "yLines", "markers",
            "height",
        ],
        prop_kinds: &[
            ("series", PropExpectation::Array),
            ("xDomain", PropExpectation::DomainPair),
            ("yDomain", PropExpectation::DomainPair),
            ("xLabel", PropExpectation::String),
            ("yLabel", PropExpectation::String),
            ("xLines", PropExpectation::Array),
            ("yLines", PropExpectation::Array),
            ("markers", PropExpectation::Array),
            ("height", PropExpectation::Number),
        ],
    },
];

pub const FN_ARITY_SPECS: &[FnAritySpec] = &[
    FnAritySpec {
        name: "clamp",
        min_args: 3,
        max_args: 3,
        signature: "clamp(value, min, max)",
    },
    FnAritySpec {
        name: "linspace",
        min_args: 3,
        max_args: 3,
        signature: "linspace(start, end, count)",
    },
    FnAritySpec {
        name: "range",
        min_args: 2,
        max_args: 3,
        signature: "range(start, end, step?)",
    },
    FnAritySpec {
        name: "formatNumber",
        min_args: 1,
        max_args: 2,
        signature: "formatNumber(value, digits?)",
    },
    FnAritySpec {
        name: "sum",
        min_args: 1,
        max_args: 1,
        signature: "sum(values)",
    },
    FnAritySpec {
        name: "mean",
        min_args: 1,
        max_args: 1,
        signature: "mean(values)",
    },
    FnAritySpec {
        name: "softmax",
        min_args: 1,
        max_args: 1,
        signature: "softmax(logits)",
    },
    FnAritySpec {
        name: "klDivergence",
        min_args: 2,
        max_args: 2,
        signature: "klDivergence(p, q)",
    },
];

pub fn component_spec(name: &str) -> Option<&'static ComponentSpec> {
    COMPONENT_SPECS.iter().find(|spec| spec.name == name)
}

pub fn fn_arity_spec(name: &str) -> Option<&'static FnAritySpec> {
    FN_ARITY_SPECS.iter().find(|spec| spec.name == name)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::BTreeSet;

    fn extract_dts_names(prefix: &str) -> BTreeSet<String> {
        WIDGET_SDK_V1_DTS
            .lines()
            .filter_map(|line| line.trim().strip_prefix(prefix))
            .map(|rest| {
                rest.chars()
                    .take_while(|c| c.is_ascii_alphanumeric() || *c == '_')
                    .collect::<String>()
            })
            .filter(|name| !name.is_empty())
            .collect()
    }

    #[test]
    fn sdk_tables_match_dts_declarations_one_to_one() {
        let dts_values = extract_dts_names("export declare function ");
        let table_values: BTreeSet<String> = WIDGET_VALUE_EXPORTS
            .iter()
            .map(|s| (*s).to_owned())
            .collect();
        assert_eq!(
            dts_values, table_values,
            "WIDGET_VALUE_EXPORTS must match sdk-v1.d.ts functions 1-to-1"
        );

        let dts_types = extract_dts_names("export interface ");
        let table_types: BTreeSet<String> = WIDGET_TYPE_EXPORTS
            .iter()
            .map(|s| (*s).to_owned())
            .collect();
        assert_eq!(
            dts_types, table_types,
            "WIDGET_TYPE_EXPORTS must match sdk-v1.d.ts interfaces 1-to-1"
        );
    }

    #[test]
    fn guide_example_compiles_cleanly_and_has_no_phantom_exports() {
        let widgets = crate::guide::guide(Some("widgets")).unwrap();
        let text = widgets.to_string();
        assert!(!text.contains("WidgetFrame"));
        let example = widgets["example_source"].as_str().unwrap();
        crate::widget_compiler::compile_widget("v1", example)
            .expect("widgets guide example must compile cleanly");

        let sdk_guide = crate::guide::guide(Some("widget_sdk")).unwrap();
        assert_eq!(
            sdk_guide["typescript_declarations"].as_str().unwrap(),
            WIDGET_SDK_V1_DTS
        );
    }
}
