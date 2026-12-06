//! The run form of a global script: its preset, each parameter (by its
//! type: a switch, a choice, a number, a path, text), extra arguments, and
//! where it runs — over `cortx_core::run_prep`, as the app's Run dialog and
//! `cortx run` do, and remembered for the next run in all three.

use cortx_core::models::{GlobalScript, ScriptParamType};
use cortx_core::run_prep::{self, PreparedRun, RunChoices, WorkingDirChoice};

use super::text::TextInput;

/// A row of the form.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Field {
    Preset,
    Param(usize),
    Extra,
    Dir,
    DirPath,
    Run,
}

pub struct RunForm {
    pub script: GlobalScript,
    pub choices: RunChoices,
    /// Index into `fields()`.
    pub focus: usize,
    /// The field being typed in, and its value before (Esc puts it back).
    pub editing: Option<(Field, TextInput, String)>,
    /// Where `cortx` was started: "here".
    pub here: String,
}

/// What a key did to the form.
pub enum FormOutcome {
    Stay,
    Close,
    Run,
}

impl RunForm {
    pub fn new(script: GlobalScript, choices: RunChoices, here: String) -> Self {
        let mut form = Self { script, choices, focus: 0, editing: None, here };
        // Start on the first thing to fill in, else on the first parameter.
        let fields = form.fields();
        form.focus = form
            .missing_field()
            .and_then(|f| fields.iter().position(|x| *x == f))
            .or_else(|| fields.iter().position(|f| matches!(f, Field::Param(_))))
            .unwrap_or(fields.len() - 1);
        form
    }

    pub fn fields(&self) -> Vec<Field> {
        let mut out = Vec::new();
        if !self.script.parameter_presets.is_empty() {
            out.push(Field::Preset);
        }
        out.extend((0..self.script.parameters.len()).map(Field::Param));
        out.push(Field::Extra);
        out.push(Field::Dir);
        if matches!(self.choices.working_dir, WorkingDirChoice::Path { .. }) {
            out.push(Field::DirPath);
        }
        out.push(Field::Run);
        out
    }

    pub fn focused(&self) -> Field {
        let fields = self.fields();
        fields[self.focus.min(fields.len() - 1)]
    }

    pub fn preview(&self) -> Result<PreparedRun, String> {
        run_prep::prepare(&self.script, &self.choices, Some(&self.here))
    }

    /// The first required parameter left empty.
    fn missing_field(&self) -> Option<Field> {
        self.script.parameters.iter().enumerate().find_map(|(i, p)| {
            let empty = self.choices.values.get(&p.name).map(|v| v.trim().is_empty()).unwrap_or(true);
            (p.required && p.param_type != ScriptParamType::Bool && empty).then_some(Field::Param(i))
        })
    }

    pub fn is_on(&self, i: usize) -> bool {
        let p = &self.script.parameters[i];
        p.required || self.choices.enabled.get(&p.name).copied().unwrap_or(false)
    }

    pub fn value(&self, i: usize) -> String {
        self.choices.values.get(&self.script.parameters[i].name).cloned().unwrap_or_default()
    }

    fn set_value(&mut self, i: usize, v: String) {
        let name = self.script.parameters[i].name.clone();
        self.choices.values.insert(name.clone(), v);
        self.choices.enabled.insert(name, true);
    }

    fn toggle_on(&mut self, i: usize) {
        let p = &self.script.parameters[i];
        if p.required {
            return;
        }
        let on = !self.is_on(i);
        self.choices.enabled.insert(p.name.clone(), on);
    }

    /// The preset shown: `None` for none.
    pub fn preset_name(&self) -> Option<&str> {
        let id = self.choices.preset_id.as_deref()?;
        self.script.parameter_presets.iter().find(|p| p.id == id).map(|p| p.name.as_str())
    }

    fn cycle_preset(&mut self, step: isize) {
        let presets = &self.script.parameter_presets;
        let n = presets.len() as isize + 1; // + "none"
        let cur = self
            .choices
            .preset_id
            .as_deref()
            .and_then(|id| presets.iter().position(|p| p.id == id))
            .map(|i| i as isize + 1)
            .unwrap_or(0);
        let next = (cur + step).rem_euclid(n);
        let (extra, dir) = (self.choices.extra_args.clone(), self.choices.working_dir.clone());
        let mut c = run_prep::default_choices(&self.script);
        if next > 0 {
            let preset = presets[(next - 1) as usize].clone();
            run_prep::apply_preset(&self.script, &mut c, &preset);
        }
        c.extra_args = extra;
        c.working_dir = dir;
        self.choices = c;
    }

    /// Back to the script's defaults (and its default preset).
    pub fn reset(&mut self) {
        let (extra, dir) = (self.choices.extra_args.clone(), self.choices.working_dir.clone());
        self.choices = run_prep::fresh_choices(&self.script);
        self.choices.extra_args = extra;
        self.choices.working_dir = dir;
    }

    fn cycle_dir(&mut self, step: isize) {
        let order = [0, 1, 2]; // script, here, path
        let cur = match self.choices.working_dir {
            WorkingDirChoice::Script => 0,
            WorkingDirChoice::Here => 1,
            WorkingDirChoice::Path { .. } => 2,
        };
        let next = order[(cur + step).rem_euclid(3) as usize];
        self.choices.working_dir = match next {
            0 => WorkingDirChoice::Script,
            1 => WorkingDirChoice::Here,
            _ => WorkingDirChoice::Path { path: self.here.clone() },
        };
    }

    /// The script's own folder, as the "Runs in" row names it.
    pub fn own_dir(&self) -> String {
        run_prep::resolve_dir(&self.script, &WorkingDirChoice::Script, Some(&self.here))
    }

    fn cycle_enum(&mut self, i: usize, step: isize) {
        let p = &self.script.parameters[i];
        if p.enum_values.is_empty() {
            return;
        }
        let cur = self.value(i);
        let n = p.enum_values.len() as isize;
        let at = p.enum_values.iter().position(|v| *v == cur).map(|x| x as isize).unwrap_or(-1);
        let next = p.enum_values[((at + step).rem_euclid(n)) as usize].clone();
        self.set_value(i, next);
    }

    fn is_choice(&self, i: usize) -> bool {
        let p = &self.script.parameters[i];
        p.param_type == ScriptParamType::Enum && !p.enum_values.is_empty() && p.nargs.is_none()
    }

    /// A field typed into (text, number, path, extra arguments, a folder).
    fn is_text(&self, f: Field) -> bool {
        match f {
            Field::Param(i) => self.script.parameters[i].param_type != ScriptParamType::Bool && !self.is_choice(i),
            Field::Extra | Field::DirPath => true,
            _ => false,
        }
    }

    fn text_of(&self, f: Field) -> String {
        match f {
            Field::Param(i) => self.value(i),
            Field::Extra => self.choices.extra_args.clone(),
            Field::DirPath => match &self.choices.working_dir {
                WorkingDirChoice::Path { path } => path.clone(),
                _ => String::new(),
            },
            _ => String::new(),
        }
    }

    fn put_text(&mut self, f: Field, v: String) {
        match f {
            Field::Param(i) => self.set_value(i, v),
            Field::Extra => self.choices.extra_args = v,
            Field::DirPath => self.choices.working_dir = WorkingDirChoice::Path { path: v },
            _ => {}
        }
    }

    pub fn start_edit(&mut self) {
        let f = self.focused();
        if self.is_text(f) {
            let v = self.text_of(f);
            self.editing = Some((f, TextInput::new(&v), v));
        }
    }

    fn commit(&mut self) {
        if let Some((f, input, _)) = self.editing.take() {
            self.put_text(f, input.text());
        }
    }

    fn move_by(&mut self, step: isize) {
        let n = self.fields().len() as isize;
        self.focus = (self.focus as isize + step).clamp(0, n - 1) as usize;
    }

    /// Typed text pasted in (bracketed paste): into the field being edited,
    /// or the focused text field.
    pub fn paste(&mut self, text: &str) {
        if self.editing.is_none() {
            self.start_edit();
        }
        if let Some((_, input, _)) = self.editing.as_mut() {
            input.insert_str(text);
        }
    }

    pub fn key(&mut self, key: crossterm::event::KeyEvent) -> FormOutcome {
        use crossterm::event::{KeyCode as K, KeyModifiers as M};
        let ctrl = key.modifiers.contains(M::CONTROL);
        // Run from anywhere: Ctrl+R, F5.
        if (ctrl && key.code == K::Char('r')) || key.code == K::F(5) {
            self.commit();
            return FormOutcome::Run;
        }
        if let Some((_, input, original)) = self.editing.as_mut() {
            match key.code {
                K::Esc => {
                    let original = original.clone();
                    let f = self.editing.take().unwrap().0;
                    self.put_text(f, original);
                }
                K::Enter | K::Tab | K::Down => {
                    self.commit();
                    self.move_by(1);
                }
                K::BackTab | K::Up => {
                    self.commit();
                    self.move_by(-1);
                }
                K::Backspace => input.backspace(),
                K::Delete => input.delete(),
                K::Left => input.left(),
                K::Right => input.right(),
                K::Home => input.home(),
                K::End => input.end(),
                K::Char('w') if ctrl => input.delete_word(),
                K::Char('u') if ctrl => input.clear(),
                K::Char(c) if !ctrl => input.insert(c),
                _ => {}
            }
            return FormOutcome::Stay;
        }
        let f = self.focused();
        match key.code {
            K::Esc => return FormOutcome::Close,
            K::Char('q') if !self.is_text(f) => return FormOutcome::Close,
            K::Down | K::Tab | K::Char('j') if !(self.is_text(f) && key.code == K::Char('j')) => self.move_by(1),
            K::Up | K::BackTab | K::Char('k') if !(self.is_text(f) && key.code == K::Char('k')) => self.move_by(-1),
            K::Char('d') if ctrl => self.reset(),
            K::Left | K::Right => {
                let step = if key.code == K::Left { -1 } else { 1 };
                match f {
                    Field::Preset => self.cycle_preset(step),
                    Field::Dir => self.cycle_dir(step),
                    Field::Param(i) if self.is_choice(i) => self.cycle_enum(i, step),
                    Field::Param(i) if self.script.parameters[i].param_type == ScriptParamType::Bool => {
                        let v = if self.value(i) == "true" { "false" } else { "true" };
                        self.set_value(i, v.into());
                    }
                    _ => {}
                }
            }
            K::Char(' ') => match f {
                Field::Param(i) if self.script.parameters[i].param_type == ScriptParamType::Bool => {
                    let v = if self.value(i) == "true" { "false" } else { "true" };
                    self.set_value(i, v.into());
                }
                Field::Param(i) => self.toggle_on(i),
                Field::Preset => self.cycle_preset(1),
                Field::Dir => self.cycle_dir(1),
                _ => self.start_edit(),
            },
            K::Enter => match f {
                Field::Run => {
                    return FormOutcome::Run;
                }
                Field::Preset => self.cycle_preset(1),
                Field::Dir => self.cycle_dir(1),
                Field::Param(i) if self.script.parameters[i].param_type == ScriptParamType::Bool => {
                    let v = if self.value(i) == "true" { "false" } else { "true" };
                    self.set_value(i, v.into());
                }
                Field::Param(i) if self.is_choice(i) => self.cycle_enum(i, 1),
                _ => self.start_edit(),
            },
            K::Delete if matches!(f, Field::Param(_)) => {
                if let Field::Param(i) = f {
                    self.toggle_on(i);
                }
            }
            K::Backspace if self.is_text(f) => {
                self.start_edit();
                if let Some((_, input, _)) = self.editing.as_mut() {
                    input.backspace();
                }
            }
            // Typing on a text field starts editing it.
            K::Char(c) if !ctrl && self.is_text(f) => {
                self.start_edit();
                if let Some((_, input, _)) = self.editing.as_mut() {
                    input.insert(c);
                }
            }
            _ => {}
        }
        FormOutcome::Stay
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crossterm::event::{KeyCode, KeyEvent, KeyModifiers};
    use cortx_core::models::ScriptParameter;

    fn key(c: KeyCode) -> KeyEvent {
        KeyEvent::new(c, KeyModifiers::NONE)
    }

    fn script() -> GlobalScript {
        let mut s = GlobalScript::new("bot".into(), "python bot.py".into(), None);
        let p = |name: &str, t: ScriptParamType, req: bool| ScriptParameter {
            name: name.into(),
            param_type: t,
            short_flag: None,
            long_flag: Some(format!("--{name}")),
            description: None,
            default_value: None,
            required: req,
            enum_values: if name == "env" { vec!["dev".into(), "prod".into()] } else { vec![] },
            nargs: None,
        };
        s.parameters = vec![p("token", ScriptParamType::String, true), p("env", ScriptParamType::Enum, false), p("debug", ScriptParamType::Bool, false)];
        s
    }

    #[test]
    fn fill_in_and_run() {
        let s = script();
        let mut f = RunForm::new(s.clone(), run_prep::fresh_choices(&s), "/home/me".into());
        assert_eq!(f.focused(), Field::Param(0), "starts on what is missing");
        assert!(f.preview().is_err());
        for c in "tök".chars() {
            f.key(key(KeyCode::Char(c)));
        }
        f.key(key(KeyCode::Enter)); // commit, next: env
        f.key(key(KeyCode::Right)); // dev
        f.key(key(KeyCode::Right)); // prod
        f.key(key(KeyCode::Down)); // debug
        f.key(key(KeyCode::Char(' ')));
        let run = f.preview().unwrap();
        assert_eq!(run.args, vec!["bot.py", "--token", "tök", "--env", "prod", "--debug"]);
        assert_eq!(run.working_dir, "/home/me");
        // Down to Run, Enter runs.
        for _ in 0..4 {
            f.key(key(KeyCode::Down));
        }
        assert_eq!(f.focused(), Field::Run);
        assert!(matches!(f.key(key(KeyCode::Enter)), FormOutcome::Run));
    }
}
