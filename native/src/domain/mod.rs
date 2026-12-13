//! Native implementation of the frozen YunQi and learning rules. Public functions return
//! the service DTO (the transport's success/error envelope is applied by the caller).
mod readings;
mod relations;
mod rules;

use crate::calendar::{format_time, solar_term, YunQiCalendarTime};
use rules::*;
use serde_json::{json, Value};

pub use relations::compare_elements;
pub const RULE_VERSION: &str = "YQ-MVP-RULES-1.1.0";
pub const LEARNING_RULE_VERSION: &str = "YQ-LEARNING-RULES-1.3.0";

pub fn qi_element(qi: &str) -> &'static str {
    QI_NAMES
        .iter()
        .position(|name| *name == qi)
        .map_or("", |i| ELEMENTS[QI_ELEMENTS[i]])
}

const YEAR_RANGE_MESSAGE: &str = "年份必须是 1900 到 2100 的整数";

struct Annual {
    year: i32,
    stem: usize,
    branch: usize,
    // Seven ordered boundaries delimit six left-inclusive, right-exclusive periods.
    bounds: [YunQiCalendarTime; 7],
}

fn validate_bounds(bounds: &[YunQiCalendarTime]) -> Result<(), String> {
    if bounds.windows(2).all(|pair| pair[0] < pair[1]) {
        Ok(())
    } else {
        Err("历法服务暂时不可用".into())
    }
}

fn stage_at(bounds: &[YunQiCalendarTime], time: YunQiCalendarTime) -> Result<usize, String> {
    bounds
        .windows(2)
        .position(|p| p[0] <= time && time < p[1])
        .ok_or_else(|| "请求时点无效".to_owned())
}

impl Annual {
    fn new(year: i32, range_message: &str) -> Result<Self, String> {
        if !(1900..=2100).contains(&year) {
            return Err(range_message.into());
        }
        let cycle = (year - 1984).rem_euclid(60) as usize;
        let mut bounds = [solar_term(year, TERMS[0])?; 7];
        for (i, term) in TERMS.iter().enumerate().skip(1) {
            bounds[i] = solar_term(year, term)?;
        }
        bounds[6] = solar_term(year + 1, TERMS[0])?;
        validate_bounds(&bounds)?;
        Ok(Self {
            year,
            stem: cycle % 10,
            branch: cycle % 12,
            bounds,
        })
    }
    fn at(
        time: YunQiCalendarTime,
        civil_range_message: &str,
        year_range_message: &str,
    ) -> Result<Self, String> {
        let civil_year = time.year();
        if !(1900..=2101).contains(&civil_year) {
            return Err(civil_range_message.into());
        }
        let first = solar_term(civil_year, "大寒")?;
        let year = if time < first {
            civil_year - 1
        } else {
            civil_year
        };
        Self::new(year, year_range_message)
    }
    fn sitian(&self) -> usize {
        (self.branch + 1) % 6
    }
    fn guest_qi(&self, i: usize) -> usize {
        (self.sitian() + 4 + i) % 6
    }
    fn ganzhi(&self) -> String {
        format!("{}{}", STEMS[self.stem], BRANCHES[self.branch])
    }
    fn guest_movement(&self, i: usize) -> Movement {
        Movement::host(self.stem, (Movement::annual(self.stem).element + i) % 5)
    }
    fn annual_passages(&self) -> Vec<Value> {
        let movement = Movement::annual(self.stem);
        readings::annual(movement.name(), movement.state(), QI_NAMES[self.sitian()])
    }
    fn step(&self, i: usize) -> Value {
        let host = HOST_QI[i];
        let guest = self.guest_qi(i);
        // Move already-built DTOs into their parent. json! serializes nested Values again.
        Value::from_iter([
            ("index", (i + 1).into()),
            ("name", STEP_NAMES[i].into()),
            ("start", format_time(self.bounds[i])),
            ("end", format_time(self.bounds[i + 1])),
            ("startTerm", TERMS[i].into()),
            ("endTerm", TERMS[(i + 1) % 6].into()),
            ("hostQi", QI_NAMES[host].into()),
            ("guestQi", QI_NAMES[guest].into()),
            ("relation", qi_relation(host, guest)),
        ])
    }
    fn dto(&self) -> Value {
        let year = self.year;
        let stem = STEMS[self.stem];
        let branch = BRANCHES[self.branch];
        let sitian = QI_NAMES[self.sitian()];
        let zaiquan = QI_NAMES[self.guest_qi(5)];
        let movement = Movement::annual(self.stem);
        let start = format_time(self.bounds[0]);
        let end = format_time(self.bounds[6]);
        let from = start["localTime"].as_str().expect("calendar time DTO");
        let until = end["localTime"].as_str().expect("calendar time DTO");
        let explanations = [
            format!("{year} 运气年以北京时间 {year} 年大寒实际交节时刻为起点。"),
            format!("该运气年的实际区间为 {from} 至 {until}（左闭右开）。"),
            format!(
                "年干{stem}按规则表对应{}运{}（{}）。",
                movement.name(),
                movement.state(),
                movement.tone()
            ),
            format!("年支{branch}按规则表对应司天{sitian}、在泉{zaiquan}。"),
            format!("三之气客气与司天同为{sitian}。"),
            format!("终之气客气与在泉同为{zaiquan}。"),
        ];
        let mut six_qi = json!({"sitian":sitian,"zaiquan":zaiquan});
        six_qi["steps"] = Value::Array((0..6).map(|i| self.step(i)).collect());
        Value::from_iter([
            ("ruleVersion", RULE_VERSION.into()),
            ("year", year.into()),
            (
                "stemBranch",
                json!({"ganzhi":self.ganzhi(),"stem":stem,"branch":branch}),
            ),
            (
                "interval",
                Value::from_iter([("start", start), ("end", end)]),
            ),
            ("suiYun", movement.dto()),
            ("sixQi", six_qi),
            ("explanations", explanations.into()),
        ])
    }
    fn facts_at(&self, time: YunQiCalendarTime, idx: usize) -> Value {
        let mut result = self.dto();
        result["input"] = format_time(time);
        result["currentStep"] = result["sixQi"]["steps"][idx].clone();
        result["yearElapsedRatio"] =
            json!(year_elapsed_ratio(self.bounds[0], self.bounds[6], time));
        result["currentStepProgress"] = progress(self.bounds[idx], self.bounds[idx + 1], time);
        result
    }
    fn movement_bounds(&self) -> Result<[YunQiCalendarTime; 6], String> {
        let mut bounds = [self.bounds[0]; 6];
        bounds[5] = self.bounds[6];
        for (i, (term, days)) in MOVEMENT_OFFSETS.iter().enumerate() {
            bounds[i + 1] = solar_term(self.year, term)?.add_days(*days);
        }
        validate_bounds(&bounds)?;
        Ok(bounds)
    }
}
fn year_elapsed_ratio(
    start: YunQiCalendarTime,
    end: YunQiCalendarTime,
    time: YunQiCalendarTime,
) -> f64 {
    let duration = i128::from(end.milliseconds_since(start));
    let elapsed = i128::from(time.milliseconds_since(start));
    let thousandths = (elapsed * 2_000 + duration) / (duration * 2);
    thousandths.min(999) as f64 / 1_000.0
}
fn elapsed_ratio(start: YunQiCalendarTime, end: YunQiCalendarTime, time: YunQiCalendarTime) -> f64 {
    (((time.milliseconds_since(start) as f64 / end.milliseconds_since(start) as f64) * 1000.0)
        .round()
        / 1000.0)
        .min(0.999)
}
fn progress(start: YunQiCalendarTime, end: YunQiCalendarTime, time: YunQiCalendarTime) -> Value {
    let ratio = elapsed_ratio(start, end, time);
    let days = end.day_number() - time.day_number();
    json!({"elapsedRatio":ratio, "remainingCalendarDays":days,"endsOnInputDate":days==0})
}

pub fn year(year: i32) -> Result<Value, String> {
    Ok(Annual::new(year, YEAR_RANGE_MESSAGE)?.dto())
}
pub fn current(time: YunQiCalendarTime) -> Result<Value, String> {
    let annual = Annual::at(
        time,
        "dateTime 对应的运气年不在 1900 到 2100 支持范围内",
        YEAR_RANGE_MESSAGE,
    )?;
    Ok(annual.facts_at(time, stage_at(&annual.bounds, time)?))
}

const MOVEMENT_OFFSETS: [(&str, i64); 4] = [("春分", 13), ("芒种", 10), ("处暑", 7), ("立冬", 4)];
const MOVEMENT_NAMES: [&str; 5] = ["初运", "二运", "三运", "四运", "终运"];
fn movement_label(i: usize) -> String {
    if i == 0 || i == 5 {
        return "大寒".into();
    }
    let (term, days) = MOVEMENT_OFFSETS[i - 1];
    format!("{term}后{days}日")
}
fn movement_dto(annual: &Annual, bounds: &[YunQiCalendarTime; 6], i: usize) -> Value {
    let host = Movement::host(annual.stem, i);
    let guest = annual.guest_movement(i);
    Value::from_iter([
        ("index", (i + 1).into()),
        ("name", MOVEMENT_NAMES[i].into()),
        ("start", format_time(bounds[i])),
        ("end", format_time(bounds[i + 1])),
        ("startLabel", movement_label(i).into()),
        ("endLabel", movement_label(i + 1).into()),
        ("host", host.dto()),
        ("guest", guest.dto()),
        ("relation", movement_relation(host, guest)),
        ("boundaryMethod", "节气交节时刻加整日（教学口径，待专家确认）".into()),
        ("explanation", "主运按木火土金水排列，客运从当年中运起排；太少采用《素问·六元正纪大论》所列五音次序。交运采用节气时刻加整日，不等同于古代每运七十三日五刻定长法。".into()),
    ])
}

/// One request can use the same validated year for several times without rendering a lesson.
pub(crate) struct LearningYear {
    annual: Annual,
    movement_bounds: [YunQiCalendarTime; 6],
}

impl LearningYear {
    pub(crate) fn at(time: YunQiCalendarTime) -> Result<Self, String> {
        let annual = Annual::at(time, "请求时点超出支持范围", "请求时点无效")?;
        let movement_bounds = annual.movement_bounds()?;
        Ok(Self {
            annual,
            movement_bounds,
        })
    }

    pub(crate) fn contains(&self, time: YunQiCalendarTime) -> bool {
        self.annual.bounds[0] <= time && time < self.annual.bounds[6]
    }

    pub(crate) fn start(&self) -> YunQiCalendarTime {
        self.annual.bounds[0]
    }

    pub(crate) fn qi_starts(&self) -> impl Iterator<Item = (&'static str, YunQiCalendarTime)> + '_ {
        STEP_NAMES
            .into_iter()
            .zip(self.annual.bounds.iter().copied())
    }

    pub(crate) fn movement_starts(
        &self,
    ) -> impl Iterator<Item = (&'static str, YunQiCalendarTime)> + '_ {
        MOVEMENT_NAMES
            .into_iter()
            .zip(self.movement_bounds.iter().copied())
    }

    pub(crate) fn label(&self) -> String {
        let movement = Movement::annual(self.annual.stem);
        format!(
            "{}年 · {}运{}",
            self.annual.ganzhi(),
            movement.name(),
            movement.state()
        )
    }

    fn annual_comparisons(&self, current: &Self) -> Vec<Value> {
        let birth = &self.annual;
        let now = &current.annual;
        let qi = |index: usize| ELEMENTS[QI_ELEMENTS[index]];
        vec![
            compare_elements(
                "中运对照",
                Movement::annual(birth.stem).name(),
                Movement::annual(now.stem).name(),
            ),
            compare_elements("司天对照", qi(birth.sitian()), qi(now.sitian())),
            compare_elements("在泉对照", qi(birth.guest_qi(5)), qi(now.guest_qi(5))),
        ]
    }

    pub(crate) fn annual_candidate(
        &self,
        current: &Self,
        label: &str,
        from: YunQiCalendarTime,
        until: YunQiCalendarTime,
    ) -> Value {
        let year = &self.annual;
        Value::from_iter([
            ("label", label.into()),
            ("from", format_time(from)),
            ("until", format_time(until)),
            ("year", year.year.into()),
            ("ganzhi", year.ganzhi().into()),
            ("suiYun", Movement::annual(year.stem).dto()),
            ("sitian", QI_NAMES[year.sitian()].into()),
            ("zaiquan", QI_NAMES[year.guest_qi(5)].into()),
            ("annualPassages", Value::Array(year.annual_passages())),
            (
                "comparisons",
                Value::Array(self.annual_comparisons(current)),
            ),
        ])
    }

    pub(crate) fn stage(&self, time: YunQiCalendarTime) -> Result<LearningStage<'_>, String> {
        Ok(LearningStage {
            year: self,
            time,
            qi: stage_at(&self.annual.bounds, time)?,
            movement: stage_at(&self.movement_bounds, time)?,
        })
    }
}

pub(crate) struct LearningStage<'a> {
    year: &'a LearningYear,
    time: YunQiCalendarTime,
    qi: usize,
    movement: usize,
}

impl LearningStage<'_> {
    pub(crate) fn comparisons(&self, current: &Self) -> Vec<Value> {
        let birth = &self.year.annual;
        let now = &current.year.annual;
        let mut comparisons = self.year.annual_comparisons(current.year);
        comparisons.push(compare_elements(
            "客运对照",
            birth.guest_movement(self.movement).name(),
            now.guest_movement(current.movement).name(),
        ));
        comparisons.push(compare_elements(
            "客气对照",
            ELEMENTS[QI_ELEMENTS[birth.guest_qi(self.qi)]],
            ELEMENTS[QI_ELEMENTS[now.guest_qi(current.qi)]],
        ));
        comparisons
    }

    pub(crate) fn dto(&self) -> Value {
        let annual = &self.year.annual;
        let bounds = &self.year.movement_bounds;
        let movements: Vec<_> = (0..5).map(|i| movement_dto(annual, bounds, i)).collect();
        let yun = Movement::annual(annual.stem);
        let sitian = annual.sitian();
        let notes = [
            "传统理论学习提示，须结合实际气候、症状及医师辨识；不作个人疾病预测。",
            "五步运采用节气交节后整日偏移的教学口径：春分后13日、芒种后10日、处暑后7日、立冬后4日。不是古代定长计刻法，交界判断待专家确认。",
            "经典摘录数据版本：YQ-CLASSICAL-READING-1.1.0。病候是原文内容，工程释义另列；摘录已核对电子文本，疑字待校勘，尚待专家审校。",
        ];
        Value::from_iter([
            ("ruleVersion", LEARNING_RULE_VERSION.into()),
            ("facts", annual.facts_at(self.time, self.qi)),
            (
                "annualRelation",
                relations::annual(yun.element, QI_ELEMENTS[sitian]),
            ),
            (
                "currentQi",
                relations::current_qi(self.qi, HOST_QI[self.qi], annual.guest_qi(self.qi)),
            ),
            ("currentMovement", movements[self.movement].clone()),
            (
                "currentMovementProgress",
                progress(bounds[self.movement], bounds[self.movement + 1], self.time),
            ),
            ("movements", Value::Array(movements)),
            ("annualPassages", Value::Array(annual.annual_passages())),
            (
                "currentPassages",
                Value::Array(readings::for_stage(QI_NAMES[sitian], self.qi + 1)),
            ),
            ("notes", notes.into()),
        ])
    }
}

pub fn learning(time: YunQiCalendarTime) -> Result<Value, String> {
    Ok(LearningYear::at(time)?.stage(time)?.dto())
}

#[cfg(test)]
mod tests;
