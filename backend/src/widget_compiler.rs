//! In-process Rust TSX-to-ESM widget compiler powered by `oxc`.
//! Enforces versioned SDK import allowlists, rejects dangerous APIs and dynamic imports,
//! injects loop-iteration budget guards, and emits actionable line/column diagnostics.

use crate::error::{Error, Result};
use oxc::{
    allocator::Allocator,
    ast::ast::{
        BindingIdentifier, CallExpression, ComputedMemberExpression, DoWhileStatement,
        ExportAllDeclaration, ExportDefaultDeclaration, ExportNamedDeclaration, Expression,
        ForInStatement, ForOfStatement, ForStatement, IdentifierReference, ImportDeclaration,
        ImportExpression, NewExpression, Program, Statement, StaticMemberExpression,
        WhileStatement,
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
use std::{collections::BTreeSet, path::Path};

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

struct SecurityVisitor<'a> {
    source: &'a str,
    allowed_imports: &'static [&'static str],
    imports: BTreeSet<String>,
    diagnostics: Vec<WidgetDiagnostic>,
    has_default_export: bool,
}

impl<'a> SecurityVisitor<'a> {
    fn new(source: &'a str, allowed_imports: &'static [&'static str]) -> Self {
        Self {
            source,
            allowed_imports,
            imports: BTreeSet::new(),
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

    fn check_import_specifier(&mut self, specifier: &str, span: Span) {
        if self.allowed_imports.contains(&specifier) {
            self.imports.insert(specifier.to_owned());
        } else {
            self.push_error(
                "disallowed_import",
                format!(
                    "import '{specifier}' is not allowed in runtime '{RUNTIME_V1}'; allowed imports: {}",
                    self.allowed_imports.join(", ")
                ),
                span,
            );
        }
    }
}

impl<'a> Visit<'a> for SecurityVisitor<'a> {
    fn visit_import_declaration(&mut self, decl: &ImportDeclaration<'a>) {
        self.check_import_specifier(decl.source.value.as_str().unwrap_or(""), decl.source.span);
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
import { useState } from "react";
import { Slider, Metric } from "@pathiel/widget";

interface Props {
  props?: { initial?: number };
}

export default function Counter({ props }: Props) {
  const [n, setN] = useState<number>(props?.initial ?? 2);
  return (
    <div>
      <Slider label="N" min={0} max={10} step={1} value={n} onChange={setN} />
      <Metric label="Square" value={String(n * n)} />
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
