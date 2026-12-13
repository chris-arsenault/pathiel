//! In-process Rust TSX-to-ESM widget compiler powered by `oxc`.
//! Enforces versioned SDK import allowlists, validates named SDK exports, JSX component
//! prop contracts, and math helper arity, rejects dangerous APIs and dynamic imports,
//! injects loop-iteration budget guards, and emits actionable line/column diagnostics.

use crate::{
    error::{Error, Result},
    widget_sdk_v1::{
        ComponentSpec, PropExpectation, REACT_VALUE_EXPORTS, WIDGET_TYPE_EXPORTS,
        WIDGET_VALUE_EXPORTS, component_spec, fn_arity_spec,
    },
};
use oxc::{
    allocator::Allocator,
    ast::ast::{
        Argument, BindingIdentifier, CallExpression, ComputedMemberExpression, DoWhileStatement,
        ExportAllDeclaration, ExportDefaultDeclaration, ExportNamedDeclaration, Expression,
        ForInStatement, ForOfStatement, ForStatement, IdentifierReference, ImportDeclaration,
        ImportDeclarationSpecifier, ImportExpression, JSXAttributeItem, JSXAttributeName,
        JSXAttributeValue, JSXElementName, JSXExpression, JSXMemberExpressionObject,
        JSXOpeningElement, NewExpression, Program, Statement, StaticMemberExpression,
        UnaryOperator, WhileStatement,
    },
    ast_visit::{Visit, VisitMut, walk, walk_mut},
    codegen::Codegen,
    parser::Parser,
    semantic::SemanticBuilder,
    span::{SPAN, SourceType, Span},
    transformer::{JsxOptions, JsxRuntime, TransformOptions, Transformer, TypeScriptOptions},
};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::{
    collections::{BTreeSet, HashMap, HashSet},
    path::Path,
};

pub const RUNTIME_V1: &str = "v1";
pub const MAX_SOURCE_BYTES: usize = 256 * 1024;
pub const MAX_BUNDLE_BYTES: usize = 384 * 1024;

const ALLOWED_V1_IMPORTS: &[&str] = &["react", "react/jsx-runtime", "@pathiel/widget"];

const BANNED_IDENTIFIERS: &[&str] = &[
    "eval",
    "Function",
    "fetch",
    "XMLHttpRequest",
    "WebSocket",
    "EventSource",
    "localStorage",
    "sessionStorage",
    "indexedDB",
    "caches",
    "parent",
    "top",
    "opener",
    "frames",
    "Worker",
    "SharedWorker",
    "importScripts",
    "globalThis",
];

const BANNED_PROPERTIES: &[&str] = &[
    "cookie",
    "parent",
    "top",
    "opener",
    "frames",
    "localStorage",
    "sessionStorage",
    "indexedDB",
    "caches",
    "fetch",
    "XMLHttpRequest",
    "WebSocket",
    "EventSource",
    "sendBeacon",
    "eval",
    "Function",
    "importScripts",
];

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct WidgetDiagnostic {
    pub severity: String,
    pub code: String,
    pub message: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub line: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub column: Option<u32>,
}

impl WidgetDiagnostic {
    pub fn error(
        code: impl Into<String>,
        message: impl Into<String>,
        line: Option<u32>,
        column: Option<u32>,
    ) -> Self {
        Self {
            severity: "error".into(),
            code: code.into(),
            message: message.into(),
            line,
            column,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CompiledWidget {
    pub runtime: String,
    pub build_hash: String,
    pub bundle_js: String,
    pub byte_size: usize,
    pub imports: Vec<String>,
    pub diagnostics: Vec<WidgetDiagnostic>,
}

pub fn supported_runtime(runtime: &str) -> bool {
    runtime == RUNTIME_V1
}

pub fn compile_error(diagnostics: Vec<WidgetDiagnostic>) -> Error {
    let summary = diagnostics
        .first()
        .map_or_else(|| "invalid widget source".into(), |d| d.message.clone());
    let values: Vec<Value> = diagnostics
        .into_iter()
        .filter_map(|d| serde_json::to_value(d).ok())
        .collect();
    Error::WidgetCompile {
        summary,
        diagnostics: values,
    }
}

fn line_col(source: &str, offset: u32) -> (u32, u32) {
    let clamped = (offset as usize).min(source.len());
    let mut line = 1u32;
    let mut col = 1u32;
    for byte in &source.as_bytes()[..clamped] {
        if *byte == b'\n' {
            line += 1;
            col = 1;
        } else {
            col += 1;
        }
    }
    (line, col)
}

fn oxc_diagnostic(
    source: &str,
    code: &str,
    err: &oxc::diagnostics::OxcDiagnostic,
) -> WidgetDiagnostic {
    let pos = err
        .labels
        .first()
        .map(|label| line_col(source, label.offset()));
    WidgetDiagnostic::error(
        code,
        err.message.to_string(),
        pos.map(|p| p.0),
        pos.map(|p| p.1),
    )
}

#[derive(Debug, Clone, Copy)]
enum StaticLiteral<'a> {
    String(&'a str),
    Number,
    Boolean,
    Array(usize),
    Object,
    Null,
}

fn classify_jsx_expression<'a>(expr: &'a JSXExpression<'a>) -> Option<StaticLiteral<'a>> {
    match expr {
        JSXExpression::StringLiteral(s) => Some(StaticLiteral::String(s.value.as_str()?)),
        JSXExpression::NumericLiteral(_) => Some(StaticLiteral::Number),
        JSXExpression::BooleanLiteral(_) => Some(StaticLiteral::Boolean),
        JSXExpression::ArrayExpression(arr) => Some(StaticLiteral::Array(arr.elements.len())),
        JSXExpression::ObjectExpression(_) => Some(StaticLiteral::Object),
        JSXExpression::NullLiteral(_) => Some(StaticLiteral::Null),
        JSXExpression::UnaryExpression(un)
            if matches!(
                un.operator,
                UnaryOperator::UnaryNegation | UnaryOperator::UnaryPlus
            ) && matches!(un.argument, Expression::NumericLiteral(_)) =>
        {
            Some(StaticLiteral::Number)
        }
        _ => None,
    }
}

fn classify_attr_value<'a>(value: Option<&'a JSXAttributeValue<'a>>) -> Option<StaticLiteral<'a>> {
    match value {
        None => Some(StaticLiteral::Boolean),
        Some(JSXAttributeValue::StringLiteral(s)) => Some(StaticLiteral::String(s.value.as_str()?)),
        Some(JSXAttributeValue::ExpressionContainer(ec)) => classify_jsx_expression(&ec.expression),
        _ => None,
    }
}

fn check_prop_expectation(
    component: &str,
    prop: &str,
    expected: PropExpectation,
    actual: StaticLiteral<'_>,
) -> Option<String> {
    match (expected, actual) {
        (PropExpectation::Number, StaticLiteral::Number)
        | (PropExpectation::Boolean, StaticLiteral::Boolean)
        | (PropExpectation::String, StaticLiteral::String(_))
        | (PropExpectation::Array, StaticLiteral::Array(_)) => None,
        (PropExpectation::DomainPair, StaticLiteral::Array(2)) => None,
        (PropExpectation::DomainPair, StaticLiteral::Array(n)) => Some(format!(
            "<{component} {prop}> expects a 2-element [min, max] tuple, got {n} elements"
        )),
        (PropExpectation::DomainPair, _) => Some(format!(
            "<{component} {prop}> expects a 2-element [min, max] numeric array"
        )),
        (PropExpectation::Enum(allowed), StaticLiteral::String(val)) => {
            if allowed.contains(&val) {
                None
            } else {
                Some(format!(
                    "<{component} {prop}=\"{val}\"> is invalid; expected one of: {}",
                    allowed.join(", ")
                ))
            }
        }
        (PropExpectation::Enum(allowed), _) => Some(format!(
            "<{component} {prop}> expects one of: {}",
            allowed.join(", ")
        )),
        (PropExpectation::Number, _) => {
            Some(format!("<{component} {prop}> expects a numeric expression"))
        }
        (PropExpectation::Boolean, _) => {
            Some(format!("<{component} {prop}> expects a boolean expression"))
        }
        (PropExpectation::String, _) => Some(format!("<{component} {prop}> expects a string")),
        (PropExpectation::Array, _) => Some(format!("<{component} {prop}> expects an array")),
    }
}

struct SecurityVisitor<'a> {
    source: &'a str,
    allowed_imports: &'static [&'static str],
    imports: BTreeSet<String>,
    local_to_sdk: HashMap<String, String>,
    sdk_namespaces: HashSet<String>,
    diagnostics: Vec<WidgetDiagnostic>,
    has_default_export: bool,
}

impl<'a> SecurityVisitor<'a> {
    fn new(source: &'a str, allowed_imports: &'static [&'static str]) -> Self {
        Self {
            source,
            allowed_imports,
            imports: BTreeSet::new(),
            local_to_sdk: HashMap::new(),
            sdk_namespaces: HashSet::new(),
            diagnostics: Vec::new(),
            has_default_export: false,
        }
    }

    fn push_error(&mut self, code: &str, message: impl Into<String>, span: Span) {
        let (line, col) = line_col(self.source, span.start);
        self.diagnostics.push(WidgetDiagnostic::error(
            code,
            message,
            Some(line),
            Some(col),
        ));
    }

    fn check_import_specifier(&mut self, specifier: &str, span: Span) -> bool {
        if self.allowed_imports.contains(&specifier) {
            self.imports.insert(specifier.to_owned());
            true
        } else {
            self.push_error(
                "disallowed_import",
                format!(
                    "import '{specifier}' is not allowed in runtime '{RUNTIME_V1}'; allowed imports: {}",
                    self.allowed_imports.join(", ")
                ),
                span,
            );
            false
        }
    }

    fn validate_widget_named_import(
        &mut self,
        imported: &str,
        local: &str,
        is_type: bool,
        span: Span,
    ) {
        if is_type {
            if !WIDGET_TYPE_EXPORTS.contains(&imported) && !WIDGET_VALUE_EXPORTS.contains(&imported)
            {
                self.push_error(
                    "unknown_sdk_export",
                    format!(
                        "'@pathiel/widget' does not export type '{imported}'; call guide(topic='widget_sdk') for v1 declarations"
                    ),
                    span,
                );
            }
            return;
        }
        if WIDGET_VALUE_EXPORTS.contains(&imported) {
            self.local_to_sdk
                .insert(local.to_owned(), imported.to_owned());
            return;
        }
        self.push_error(
            "unknown_sdk_export",
            format!(
                "'@pathiel/widget' does not export '{imported}'; available exports: {}",
                WIDGET_VALUE_EXPORTS.join(", ")
            ),
            span,
        );
    }

    fn validate_react_named_import(&mut self, imported: &str, is_type: bool, span: Span) {
        if is_type || REACT_VALUE_EXPORTS.contains(&imported) {
            return;
        }
        self.push_error(
            "unknown_react_export",
            format!(
                "'react' export '{imported}' is not available in runtime '{RUNTIME_V1}'; allowed exports: {}",
                REACT_VALUE_EXPORTS.join(", ")
            ),
            span,
        );
    }

    fn validate_import_bindings(&mut self, specifier: &str, decl: &ImportDeclaration<'a>) {
        let Some(specifiers) = &decl.specifiers else {
            return;
        };
        for item in specifiers {
            match item {
                ImportDeclarationSpecifier::ImportSpecifier(spec) => {
                    let imported = spec.imported.name().as_str();
                    let local = spec.local.name.as_str();
                    let is_type = decl.import_kind.is_type() || spec.import_kind.is_type();
                    if specifier == "@pathiel/widget" {
                        self.validate_widget_named_import(imported, local, is_type, spec.span);
                    } else if specifier == "react" {
                        self.validate_react_named_import(imported, is_type, spec.span);
                    }
                }
                ImportDeclarationSpecifier::ImportDefaultSpecifier(spec) => {
                    if specifier == "@pathiel/widget" {
                        self.push_error(
                            "unknown_sdk_export",
                            "'@pathiel/widget' has no default export; use named imports such as `import { Panel, Slider } from \"@pathiel/widget\"`",
                            spec.span,
                        );
                    }
                }
                ImportDeclarationSpecifier::ImportNamespaceSpecifier(spec) => {
                    if specifier == "@pathiel/widget" {
                        self.sdk_namespaces
                            .insert(spec.local.name.as_str().to_owned());
                    }
                }
            }
        }
    }

    fn resolve_jsx_sdk_component(
        &mut self,
        name: &JSXElementName<'a>,
    ) -> Option<&'static ComponentSpec> {
        match name {
            JSXElementName::IdentifierReference(ident) => {
                let sdk_name = self.local_to_sdk.get(ident.name.as_str())?;
                component_spec(sdk_name)
            }
            JSXElementName::Identifier(ident) => {
                let sdk_name = self.local_to_sdk.get(ident.name.as_str())?;
                component_spec(sdk_name)
            }
            JSXElementName::MemberExpression(mem) => {
                let JSXMemberExpressionObject::IdentifierReference(obj) = &mem.object else {
                    return None;
                };
                if !self.sdk_namespaces.contains(obj.name.as_str()) {
                    return None;
                }
                let prop = mem.property.name.as_str();
                if !WIDGET_VALUE_EXPORTS.contains(&prop) {
                    self.push_error(
                        "unknown_sdk_export",
                        format!("'@pathiel/widget' does not export '{prop}'"),
                        mem.property.span,
                    );
                    return None;
                }
                component_spec(prop)
            }
            _ => None,
        }
    }

    fn validate_jsx_component(&mut self, el: &JSXOpeningElement<'a>, spec: &ComponentSpec) {
        let mut seen = HashSet::new();
        let mut has_spread = false;
        for attr in &el.attributes {
            match attr {
                JSXAttributeItem::SpreadAttribute(_) => has_spread = true,
                JSXAttributeItem::Attribute(a) => {
                    let JSXAttributeName::Identifier(ident) = &a.name else {
                        continue;
                    };
                    let prop = ident.name.as_str();
                    seen.insert(prop);
                    if prop == "key" || prop == "children" {
                        continue;
                    }
                    if !spec.allowed.contains(&prop) {
                        self.push_error(
                            "unknown_widget_prop",
                            format!(
                                "<{}> does not accept prop '{prop}'; allowed props: {}",
                                spec.name,
                                if spec.allowed.is_empty() {
                                    "children only".into()
                                } else {
                                    spec.allowed.join(", ")
                                }
                            ),
                            a.span,
                        );
                        continue;
                    }
                    if let Some((_, expected)) = spec.prop_kinds.iter().find(|(k, _)| *k == prop)
                        && let Some(actual) = classify_attr_value(a.value.as_ref())
                        && let Some(msg) =
                            check_prop_expectation(spec.name, prop, *expected, actual)
                    {
                        self.push_error("invalid_widget_prop_type", msg, a.span);
                    }
                }
            }
        }
        if !has_spread {
            for req in spec.required {
                if !seen.contains(req) {
                    self.push_error(
                        "missing_widget_prop",
                        format!(
                            "<{}> is missing required prop '{req}'; required props: {}",
                            spec.name,
                            spec.required.join(", ")
                        ),
                        el.span,
                    );
                }
            }
        }
    }

    fn resolve_sdk_callee(&self, callee: &Expression<'a>) -> Option<&str> {
        match callee {
            Expression::Identifier(ident) => self
                .local_to_sdk
                .get(ident.name.as_str())
                .map(String::as_str),
            Expression::StaticMemberExpression(mem) => {
                let Expression::Identifier(obj) = &mem.object else {
                    return None;
                };
                if self.sdk_namespaces.contains(obj.name.as_str()) {
                    Some(mem.property.name.as_str())
                } else {
                    None
                }
            }
            _ => None,
        }
    }

    fn validate_sdk_call_arity(&mut self, expr: &CallExpression<'a>) {
        let Some(sdk_name) = self.resolve_sdk_callee(&expr.callee).map(str::to_owned) else {
            return;
        };
        let Some(spec) = fn_arity_spec(&sdk_name) else {
            return;
        };
        if expr
            .arguments
            .iter()
            .any(|arg| matches!(arg, Argument::SpreadElement(_)))
        {
            return;
        }
        let argc = expr.arguments.len();
        if !(spec.min_args..=spec.max_args).contains(&argc) {
            self.push_error(
                "invalid_sdk_call",
                format!(
                    "{} expects {}..={} argument(s), got {argc}",
                    spec.signature, spec.min_args, spec.max_args
                ),
                expr.span,
            );
        }
    }
}

impl<'a> Visit<'a> for SecurityVisitor<'a> {
    fn visit_import_declaration(&mut self, decl: &ImportDeclaration<'a>) {
        let specifier = decl.source.value.as_str().unwrap_or("");
        if self.check_import_specifier(specifier, decl.source.span) {
            self.validate_import_bindings(specifier, decl);
        }
        walk::walk_import_declaration(self, decl);
    }

    fn visit_export_all_declaration(&mut self, decl: &ExportAllDeclaration<'a>) {
        self.check_import_specifier(decl.source.value.as_str().unwrap_or(""), decl.source.span);
        walk::walk_export_all_declaration(self, decl);
    }

    fn visit_export_default_declaration(&mut self, decl: &ExportDefaultDeclaration<'a>) {
        self.has_default_export = true;
        walk::walk_export_default_declaration(self, decl);
    }

    fn visit_export_named_declaration(&mut self, decl: &ExportNamedDeclaration<'a>) {
        if decl
            .specifiers
            .iter()
            .any(|spec| spec.exported.name().as_str() == "default")
        {
            self.has_default_export = true;
        }
        walk::walk_export_named_declaration(self, decl);
    }

    fn visit_import_expression(&mut self, expr: &ImportExpression<'a>) {
        self.push_error(
            "forbidden_dynamic_import",
            "dynamic import() is not permitted in widgets",
            expr.span,
        );
        walk::walk_import_expression(self, expr);
    }

    fn visit_binding_identifier(&mut self, ident: &BindingIdentifier<'a>) {
        if ident.name.as_str().starts_with("__pathiel") {
            self.push_error(
                "reserved_identifier",
                format!(
                    "identifier '{}' uses the reserved '__pathiel' prefix",
                    ident.name
                ),
                ident.span,
            );
        }
        walk::walk_binding_identifier(self, ident);
    }

    fn visit_identifier_reference(&mut self, ident: &IdentifierReference<'a>) {
        let name = ident.name.as_str();
        if BANNED_IDENTIFIERS.contains(&name) {
            self.push_error(
                "forbidden_api",
                format!("access to '{name}' is not permitted in sandboxed widgets"),
                ident.span,
            );
        }
        walk::walk_identifier_reference(self, ident);
    }

    fn visit_static_member_expression(&mut self, expr: &StaticMemberExpression<'a>) {
        let prop = expr.property.name.as_str();
        if BANNED_PROPERTIES.contains(&prop) {
            self.push_error(
                "forbidden_api",
                format!("property access '.{prop}' is not permitted in sandboxed widgets"),
                expr.property.span,
            );
        } else if let Expression::Identifier(obj) = &expr.object
            && self.sdk_namespaces.contains(obj.name.as_str())
            && !WIDGET_VALUE_EXPORTS.contains(&prop)
        {
            self.push_error(
                "unknown_sdk_export",
                format!("'@pathiel/widget' does not export '{prop}'"),
                expr.property.span,
            );
        }
        walk::walk_static_member_expression(self, expr);
    }

    fn visit_computed_member_expression(&mut self, expr: &ComputedMemberExpression<'a>) {
        if let Expression::StringLiteral(lit) = &expr.expression
            && let Some(prop) = lit.value.as_str()
            && BANNED_PROPERTIES.contains(&prop)
        {
            self.push_error(
                "forbidden_api",
                format!("property access ['{prop}'] is not permitted in sandboxed widgets"),
                lit.span,
            );
        }
        walk::walk_computed_member_expression(self, expr);
    }

    fn visit_jsx_opening_element(&mut self, el: &JSXOpeningElement<'a>) {
        if let Some(spec) = self.resolve_jsx_sdk_component(&el.name) {
            self.validate_jsx_component(el, spec);
        }
        walk::walk_jsx_opening_element(self, el);
    }

    fn visit_call_expression(&mut self, expr: &CallExpression<'a>) {
        if let Expression::Identifier(ident) = &expr.callee
            && matches!(ident.name.as_str(), "eval" | "Function")
        {
            self.push_error(
                "forbidden_api",
                format!("calling '{}' is not permitted in widgets", ident.name),
                expr.span,
            );
        }
        self.validate_sdk_call_arity(expr);
        walk::walk_call_expression(self, expr);
    }

    fn visit_new_expression(&mut self, expr: &NewExpression<'a>) {
        if let Expression::Identifier(ident) = &expr.callee
            && ident.name.as_str() == "Function"
        {
            self.push_error(
                "forbidden_api",
                "constructing 'new Function' is not permitted in widgets",
                expr.span,
            );
        }
        walk::walk_new_expression(self, expr);
    }
}

struct LoopGuardInjector<'a> {
    allocator: &'a Allocator,
    injected: bool,
}

impl<'a> LoopGuardInjector<'a> {
    fn new(allocator: &'a Allocator) -> Self {
        Self {
            allocator,
            injected: false,
        }
    }

    fn parse_stmt(&self, code: &'static str) -> Statement<'a> {
        Parser::new(self.allocator, code, SourceType::mjs())
            .parse()
            .program
            .body
            .pop()
            .expect("valid static statement")
    }

    fn guard_body(&mut self, body: &mut Statement<'a>) {
        self.injected = true;
        let tick = self.parse_stmt("__pathielTick();");
        if let Statement::BlockStatement(block) = body {
            block.body.insert(0, tick);
            return;
        }
        let Statement::BlockStatement(mut block) = self.parse_stmt("{}") else {
            unreachable!("empty block parses as BlockStatement");
        };
        let original = std::mem::replace(body, self.parse_stmt(";"));
        block.body.push(tick);
        block.body.push(original);
        *body = Statement::BlockStatement(block);
    }
}

impl<'a> VisitMut<'a> for LoopGuardInjector<'a> {
    fn visit_while_statement(&mut self, stmt: &mut WhileStatement<'a>) {
        walk_mut::walk_while_statement(self, stmt);
        self.guard_body(&mut stmt.body);
    }

    fn visit_do_while_statement(&mut self, stmt: &mut DoWhileStatement<'a>) {
        walk_mut::walk_do_while_statement(self, stmt);
        self.guard_body(&mut stmt.body);
    }

    fn visit_for_statement(&mut self, stmt: &mut ForStatement<'a>) {
        walk_mut::walk_for_statement(self, stmt);
        self.guard_body(&mut stmt.body);
    }

    fn visit_for_in_statement(&mut self, stmt: &mut ForInStatement<'a>) {
        walk_mut::walk_for_in_statement(self, stmt);
        self.guard_body(&mut stmt.body);
    }

    fn visit_for_of_statement(&mut self, stmt: &mut ForOfStatement<'a>) {
        walk_mut::walk_for_of_statement(self, stmt);
        self.guard_body(&mut stmt.body);
    }
}

fn validate_inputs(runtime: &str, source: &str) -> Result<()> {
    if !supported_runtime(runtime) {
        return Err(compile_error(vec![WidgetDiagnostic::error(
            "unsupported_runtime",
            format!("unsupported widget runtime '{runtime}'; expected '{RUNTIME_V1}'"),
            None,
            None,
        )]));
    }
    if source.trim().is_empty() {
        return Err(compile_error(vec![WidgetDiagnostic::error(
            "empty_source",
            "widget source must not be empty",
            Some(1),
            Some(1),
        )]));
    }
    if source.len() > MAX_SOURCE_BYTES {
        return Err(compile_error(vec![WidgetDiagnostic::error(
            "source_too_large",
            format!(
                "widget source is {} bytes; maximum allowed is {MAX_SOURCE_BYTES} bytes",
                source.len()
            ),
            None,
            None,
        )]));
    }
    Ok(())
}

fn transform_program<'a>(
    allocator: &'a Allocator,
    source: &str,
    program: &mut Program<'a>,
) -> Result<bool> {
    let semantic = SemanticBuilder::new()
        .with_check_syntax_error(true)
        .build(program);
    if !semantic.diagnostics.is_empty() {
        let diags = semantic
            .diagnostics
            .iter()
            .map(|e| oxc_diagnostic(source, "semantic_error", e))
            .collect();
        return Err(compile_error(diags));
    }

    let options = TransformOptions {
        typescript: TypeScriptOptions::default(),
        jsx: JsxOptions {
            runtime: JsxRuntime::Automatic,
            import_source: Some("react".into()),
            ..JsxOptions::default()
        },
        ..TransformOptions::default()
    };
    let scoping = semantic.semantic.into_scoping();
    let transformed = Transformer::new(allocator, Path::new("widget.tsx"), &options)
        .build_with_scoping(scoping, program);
    if !transformed.diagnostics.is_empty() {
        let diags = transformed
            .diagnostics
            .iter()
            .map(|e| oxc_diagnostic(source, "transform_error", e))
            .collect();
        return Err(compile_error(diags));
    }

    let mut injector = LoopGuardInjector::new(allocator);
    injector.visit_program(program);
    Ok(injector.injected)
}

pub fn compile_widget(runtime: &str, source: &str) -> Result<CompiledWidget> {
    validate_inputs(runtime, source)?;

    let allocator = Allocator::default();
    let parsed = Parser::new(&allocator, source, SourceType::tsx()).parse();
    if !parsed.diagnostics.is_empty() {
        let diags = parsed
            .diagnostics
            .iter()
            .map(|e| oxc_diagnostic(source, "syntax_error", e))
            .collect();
        return Err(compile_error(diags));
    }

    let mut program = parsed.program;
    let mut visitor = SecurityVisitor::new(source, ALLOWED_V1_IMPORTS);
    for (specifier, entries) in &parsed.module_record.requested_modules {
        let span = entries.first().map_or(SPAN, |entry| entry.span);
        visitor.check_import_specifier(specifier.as_str(), span);
    }
    visitor.visit_program(&program);
    if !visitor.has_default_export {
        visitor.diagnostics.push(WidgetDiagnostic::error(
            "missing_default_export",
            "widget must export a default React component (export default function Widget(...) { ... })",
            Some(1),
            Some(1),
        ));
    }
    if !visitor.diagnostics.is_empty() {
        return Err(compile_error(visitor.diagnostics));
    }

    let injected_guard = transform_program(&allocator, source, &mut program)?;
    let mut bundle_js = Codegen::new().build(&program).code;
    if injected_guard {
        bundle_js.insert_str(
            0,
            "import { __tick as __pathielTick } from \"@pathiel/widget\";\n",
        );
    }

    let byte_size = bundle_js.len();
    if byte_size > MAX_BUNDLE_BYTES {
        return Err(compile_error(vec![WidgetDiagnostic::error(
            "bundle_too_large",
            format!(
                "compiled widget is {byte_size} bytes; maximum allowed is {MAX_BUNDLE_BYTES} bytes"
            ),
            None,
            None,
        )]));
    }

    let mut imports = visitor.imports;
    if injected_guard {
        imports.insert("@pathiel/widget".into());
    }
    if bundle_js.contains("react/jsx-runtime") {
        imports.insert("react/jsx-runtime".into());
    }
    let hash_input = format!("{runtime}\0{bundle_js}");
    let build_hash = format!("{:x}", Sha256::digest(hash_input.as_bytes()));

    Ok(CompiledWidget {
        runtime: runtime.to_owned(),
        build_hash,
        bundle_js,
        byte_size,
        imports: imports.into_iter().collect(),
        diagnostics: Vec::new(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn compiles_tsx_and_strips_types() {
        let source = r#"
import { useState, type ReactNode } from "react";
import { Slider, Metric, Plot2D, type PlotSeries } from "@pathiel/widget";

interface Props {
  props?: { initial?: number };
}

export default function Counter({ props }: Props): ReactNode {
  const [n, setN] = useState<number>(props?.initial ?? 2);
  const series: PlotSeries[] = [{ id: "sq", points: [{ x: n, y: n * n }] }];
  return (
    <div>
      <Slider label="N" min={0} max={10} step={1} value={n} onChange={setN} />
      <Metric label="Square" value={String(n * n)} tone="ink" />
      <Plot2D series={series} xDomain={[-1, 10]} height={220} />
    </div>
  );
}
"#;
        let compiled = compile_widget("v1", source).expect("valid TSX compiles");
        assert_eq!(compiled.runtime, "v1");
        assert!(!compiled.bundle_js.contains("interface Props"));
        assert!(compiled.bundle_js.contains("react/jsx-runtime"));
        assert!(compiled.imports.contains(&"react".to_owned()));
        assert!(compiled.imports.contains(&"@pathiel/widget".to_owned()));
    }

    #[test]
    fn rejects_disallowed_imports_and_dangerous_apis() {
        let bad_import = r#"
import axios from "axios";
export default function W() { return <div>{String(axios)}</div>; }
"#;
        let Err(Error::WidgetCompile { diagnostics, .. }) = compile_widget("v1", bad_import) else {
            panic!("expected compile error for disallowed import");
        };
        assert_eq!(diagnostics[0]["code"], "disallowed_import");

        let bad_fetch = r#"
export default function W() {
  const load = () => fetch("https://example.com");
  return <button onClick={load}>Go</button>;
}
"#;
        let Err(Error::WidgetCompile { diagnostics, .. }) = compile_widget("v1", bad_fetch) else {
            panic!("expected compile error for fetch");
        };
        assert_eq!(diagnostics[0]["code"], "forbidden_api");

        let bad_dynamic = r#"
export default function W() {
  const go = () => import("react");
  return <button onClick={go}>Go</button>;
}
"#;
        let Err(Error::WidgetCompile { diagnostics, .. }) = compile_widget("v1", bad_dynamic)
        else {
            panic!("expected compile error for dynamic import");
        };
        assert_eq!(diagnostics[0]["code"], "forbidden_dynamic_import");
    }

    #[test]
    fn rejects_unknown_sdk_exports_and_default_import() {
        let phantom = r#"
import { WidgetFrame } from "@pathiel/widget";
export default function W() { return <WidgetFrame />; }
"#;
        let Err(Error::WidgetCompile { diagnostics, .. }) = compile_widget("v1", phantom) else {
            panic!("expected unknown_sdk_export error");
        };
        assert_eq!(diagnostics[0]["code"], "unknown_sdk_export");

        let internal = r#"
import { __tick } from "@pathiel/widget";
export default function W() { __tick(); return <div />; }
"#;
        let Err(Error::WidgetCompile { diagnostics, .. }) = compile_widget("v1", internal) else {
            panic!("expected internal export rejection");
        };
        assert_eq!(diagnostics[0]["code"], "unknown_sdk_export");

        let bad_react = r#"
import { useNonExistentHook } from "react";
export default function W() { return <div>{String(useNonExistentHook)}</div>; }
"#;
        let Err(Error::WidgetCompile { diagnostics, .. }) = compile_widget("v1", bad_react) else {
            panic!("expected unknown_react_export error");
        };
        assert_eq!(diagnostics[0]["code"], "unknown_react_export");
    }

    #[test]
    fn validates_jsx_component_props_and_math_arity() {
        let wrong_prop = r#"
import { Plot2D } from "@pathiel/widget";
export default function W() { return <Plot2D data={[]} />; }
"#;
        let Err(Error::WidgetCompile { diagnostics, .. }) = compile_widget("v1", wrong_prop) else {
            panic!("expected prop validation errors");
        };
        assert!(
            diagnostics
                .iter()
                .any(|d| d["code"] == "unknown_widget_prop")
        );
        assert!(
            diagnostics
                .iter()
                .any(|d| d["code"] == "missing_widget_prop")
        );

        let bad_types = r#"
import { Metric, Plot2D, Slider } from "@pathiel/widget";
export default function W() {
  return (
    <div>
      <Metric label="Loss" value={1} tone="danger" />
      <Slider label="LR" min="0" max={1} value={0.5} onChange={() => {}} />
      <Plot2D series={[]} xDomain={[0]} />
    </div>
  );
}
"#;
        let Err(Error::WidgetCompile { diagnostics, .. }) = compile_widget("v1", bad_types) else {
            panic!("expected invalid_widget_prop_type errors");
        };
        assert_eq!(
            diagnostics
                .iter()
                .filter(|d| d["code"] == "invalid_widget_prop_type")
                .count(),
            3
        );

        let bad_arity = r#"
import { linspace } from "@pathiel/widget";
export default function W() { return <div>{linspace(0, 1).length}</div>; }
"#;
        let Err(Error::WidgetCompile { diagnostics, .. }) = compile_widget("v1", bad_arity) else {
            panic!("expected invalid_sdk_call error");
        };
        assert_eq!(diagnostics[0]["code"], "invalid_sdk_call");
    }

    #[test]
    fn injects_loop_guard_into_all_loop_kinds() {
        let source = r#"
export default function Loops() {
  let total = 0;
  for (let i = 0; i < 5; i++) total += i;
  while (total < 10) { total += 1; }
  return <div>{total}</div>;
}
"#;
        let compiled = compile_widget("v1", source).expect("loops compile");
        assert!(
            compiled
                .bundle_js
                .contains("import { __tick as __pathielTick } from \"@pathiel/widget\";")
        );
        assert_eq!(compiled.bundle_js.matches("__pathielTick()").count(), 2);
    }

    #[test]
    fn reports_missing_default_export_and_syntax_line() {
        let no_default = "export function Helper() { return 1; }";
        let Err(Error::WidgetCompile { diagnostics, .. }) = compile_widget("v1", no_default) else {
            panic!("expected missing default export error");
        };
        assert_eq!(diagnostics[0]["code"], "missing_default_export");

        let bad_syntax = "export default function W() {\n  const x = ;\n  return <div />;\n}";
        let Err(Error::WidgetCompile { diagnostics, .. }) = compile_widget("v1", bad_syntax) else {
            panic!("expected syntax error");
        };
        assert_eq!(diagnostics[0]["code"], "syntax_error");
        assert_eq!(diagnostics[0]["line"], 2);
    }
}
