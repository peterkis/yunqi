//! Date-only birthdays are half-open intervals. A solar-term day can be ambiguous.
use super::{format_time, parse_datetime, resolve_lunar_birthday, solar_term, YunQiCalendarTime};
use crate::domain::{LearningYear, LEARNING_RULE_VERSION};
use serde_json::{json, Value};

const INVALID: &str = "请求参数无效";
const KNOWN: &str =
    "按所填公历出生时刻计算，统一采用固定北京时间 UTC+08；不依据生日判定九种体质或个体疾病风险。";
const AMBIGUOUS: &str = "出生时间不详，所填日期跨运气交界；请按真实出生时间核对以下候选，不能任选一个作为确定结论。区间左闭右开。";
const UNAMBIGUOUS: &str =
    "出生时间不详；所填日期已发生的时段归属一致。下列区间用于核对，不是推定的出生时刻。";

fn supported_day_start(start: YunQiCalendarTime) -> Result<YunQiCalendarTime, String> {
    if start.year() != 1900 {
        return Ok(start);
    }
    let minimum = solar_term(1900, "大寒")?;
    if minimum >= start.add_days(1) {
        return Err("出生日期早于支持范围".into());
    }
    Ok(if start < minimum { minimum } else { start })
}

fn scalar<'a>(value: &'a Value, pointer: &str) -> Result<&'a str, String> {
    value
        .pointer(pointer)
        .and_then(Value::as_str)
        .ok_or_else(|| format!("教学结果字段无效 {pointer}"))
}

fn asked_year(body: &Value) -> Result<i32, String> {
    body["year"]
        .as_i64()
        .filter(|y| (1900..=2100).contains(y))
        .map(|y| y as i32)
        .ok_or_else(|| "年份必须是 1900 到 2100 的整数".into())
}

pub fn year(body: &Value, now: YunQiCalendarTime) -> Result<Value, String> {
    let year = asked_year(body)?;
    let this_year = now.year();
    if year > this_year {
        return Err("出生年份不能晚于当前年份".into());
    }
    let start = parse_datetime(&format!("{year}-01-01T00:00:00"))?;
    let boundary = solar_term(year, "大寒")?;
    let until = if year == this_year {
        now.shift_milliseconds(1)
    } else {
        parse_datetime(&format!("{}-01-01T00:00:00", year + 1))?
    };
    let current = LearningYear::at(now)?;
    let mut candidates = Vec::with_capacity(2);
    for (label, from, end) in [
        ("大寒交节前", start, boundary.min(until)),
        ("大寒交节起", boundary, until),
    ] {
        if from >= end || (year == 1900 && from == start) {
            continue;
        }
        let other;
        let birth = if current.contains(from) {
            &current
        } else {
            other = LearningYear::at(from)?;
            &other
        };
        candidates.push(birth.annual_candidate(&current, label, from, end));
    }
    let mut result = json!({"birthPrecision":"year","current":null,"candidates":null,
        "message":if year==1900 {"仅年份对照 · 可计算范围从 1900 年大寒交节起"} else {"仅年份对照 · 按大寒交节划分可能归属"}});
    result["current"] = current.stage(now)?.dto();
    result["candidates"] = Value::Array(candidates);
    Ok(result)
}

// Only a day containing 大寒 can span two teaching years.
struct BirthDay {
    first: LearningYear,
    next: Option<LearningYear>,
}

impl BirthDay {
    fn new(from: YunQiCalendarTime, last: YunQiCalendarTime) -> Result<Self, String> {
        let first = LearningYear::at(from)?;
        let next = if first.contains(last) {
            None
        } else {
            Some(LearningYear::at(last)?)
        };
        Ok(Self { first, next })
    }

    fn years(&self) -> impl Iterator<Item = &LearningYear> {
        std::iter::once(&self.first).chain(&self.next)
    }

    fn at(&self, time: YunQiCalendarTime) -> Result<&LearningYear, String> {
        self.years()
            .find(|year| year.contains(time))
            .ok_or_else(|| "请求时点无效".into())
    }

    fn boundaries(&self, start: YunQiCalendarTime, end: YunQiCalendarTime) -> Vec<Value> {
        let mut result = Vec::new();
        let on_day = |at| start <= at && at < end;
        for year in self.years() {
            if on_day(year.start()) {
                result.push(json!({"label":"大寒交运气年", "at":format_time(year.start())}));
            }
            for (prefix, name, at) in year
                .qi_starts()
                .map(|(name, at)| ("交气", name, at))
                .chain(year.movement_starts().map(|(name, at)| ("交运", name, at)))
            {
                if on_day(at) {
                    result.push(json!({"label":format!("{prefix} · {name}"),"at":format_time(at)}));
                }
            }
        }
        result
    }

    fn partition(
        &self,
        from: YunQiCalendarTime,
        until: YunQiCalendarTime,
    ) -> Vec<YunQiCalendarTime> {
        let mut points = vec![from, until];
        for year in self.years() {
            // An interior year end is the next year's first qi and movement start.
            for (_, at) in year.qi_starts().chain(year.movement_starts()) {
                if from < at && at < until {
                    points.push(at);
                }
            }
        }
        points.sort_unstable();
        points.dedup();
        points
    }
}

pub fn preview(body: &Value, now: YunQiCalendarTime) -> Result<Value, String> {
    let year = asked_year(body)?;
    let calendar = body["calendar"].as_str().ok_or(INVALID)?;
    let month = body["month"]
        .as_u64()
        .filter(|m| (1..=12).contains(m))
        .ok_or(INVALID)? as u32;
    let day = body["day"]
        .as_u64()
        .filter(|d| (1..=31).contains(d))
        .ok_or(INVALID)? as u32;
    let leap = body
        .get("leap")
        .map(|v| v.as_bool().ok_or(INVALID))
        .transpose()?;
    if year > now.year() || (calendar == "solar" && leap.is_some()) {
        return Err("出生日期或历法选项无效".into());
    }
    let dates = match calendar {
        "lunar" => resolve_lunar_birthday(year, month, day, leap),
        "solar" => vec![
            json!({"birthDate":format!("{year:04}-{month:02}-{day:02}"),"lunarLabel":"","leap":false}),
        ],
        _ => return Err(INVALID.into()),
    };
    let mut matches = Vec::new();
    for mut date in dates {
        let birth_date = scalar(&date, "/birthDate")?;
        let start = parse_datetime(&format!("{birth_date}T00:00:00"))?;
        if now < start {
            continue;
        }
        let end = start.add_days(1);
        if year == 1900 && solar_term(1900, "大寒")? >= end {
            continue;
        }
        // Show all of today's boundaries but only the years already possible at request time.
        let last = end.shift_milliseconds(-1);
        let day = BirthDay::new(supported_day_start(start)?, last)?;
        let possible = day.at(now.min(last))?;
        let mut labels = vec![day.first.label()];
        if possible.start() != day.first.start() {
            labels.push(possible.label());
        }
        date["annualLabels"] = labels.into();
        date["boundaries"] = Value::Array(day.boundaries(start, end));
        matches.push(date);
    }
    let mut result = json!({});
    result["matches"] = Value::Array(matches);
    Ok(result)
}

pub fn comparison(body: &Value, now: YunQiCalendarTime) -> Result<Value, String> {
    let date = body["birthDate"].as_str().ok_or(INVALID)?;
    let time = body
        .get("birthTime")
        .map(|v| v.as_str().ok_or(INVALID))
        .transpose()?;
    let start = parse_datetime(&format!("{date}T{}", time.unwrap_or("00:00:00")))?;
    let from = if time.is_some() {
        start
    } else {
        supported_day_start(start)?
    };
    if now < from {
        return Err("出生时间不能晚于当前时点".into());
    }
    let current_year = LearningYear::at(now)?;
    let current = current_year.stage(now)?;
    let until = start.add_days(1).min(now.shift_milliseconds(1));
    let last = if time.is_some() {
        from
    } else {
        until.shift_milliseconds(-1)
    };
    let day = BirthDay::new(from, last)?;
    let (points, precision, message) = if time.is_some() {
        (vec![from, from], "time", KNOWN)
    } else {
        let points = day.partition(from, until);
        let message = if points.len() > 2 {
            AMBIGUOUS
        } else {
            UNAMBIGUOUS
        };
        (points, "date", message)
    };
    let ambiguous = points.len() > 2;
    let mut result = json!({"ruleVersion":LEARNING_RULE_VERSION,"birthPrecision":precision,
        "ambiguous":ambiguous,"message":message});
    let mut candidates = Vec::with_capacity(points.len() - 1);
    for (i, pair) in points.windows(2).enumerate() {
        let sample = day.at(pair[0])?.stage(pair[0])?;
        let label = if time.is_some() {
            "已知出生时刻".into()
        } else if ambiguous {
            format!("可能归属 {}", i + 1)
        } else {
            "当日已知时段归属一致".into()
        };
        candidates.push(Value::from_iter([
            ("label", Value::String(label)),
            ("from", format_time(pair[0])),
            ("until", format_time(pair[1])),
            ("learning", sample.dto()),
            ("comparisons", Value::Array(sample.comparisons(&current))),
        ]));
    }
    result["current"] = current.dto();
    result["candidates"] = Value::Array(candidates);
    Ok(result)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn dahan_day_all_ownerships_use_half_open_ranges() {
        let now = parse_datetime("2026-01-21T00:00:00").unwrap();
        let result = comparison(&json!({"birthDate":"2024-01-20"}), now).unwrap();
        let candidates = result["candidates"].as_array().unwrap();
        assert_eq!(candidates.len(), 2);
        assert_eq!(candidates[0]["until"], candidates[1]["from"]);
        assert_eq!(
            candidates[1]["from"]["epochMilliseconds"],
            1_705_759_642_000_i64
        );
        assert_eq!(candidates[0]["learning"]["facts"]["year"], 2023);
        assert_eq!(candidates[1]["learning"]["facts"]["year"], 2024);
    }

    #[test]
    fn day_precision_clips_at_the_present_and_supported_lower_endpoint() {
        let now = parse_datetime("2024-01-20T12:00:00.007").unwrap();
        let result = comparison(&json!({"birthDate":"2024-01-20"}), now).unwrap();
        assert_eq!(result["candidates"].as_array().unwrap().len(), 1);
        assert_eq!(
            result["candidates"][0]["until"]["epochMilliseconds"],
            now.shift_milliseconds(1).epoch()
        );
        let cutoff = solar_term(1900, "大寒").unwrap();
        let date = format_time(cutoff)["localTime"].as_str().unwrap()[..10].to_owned();
        let result = comparison(&json!({"birthDate":date}), now).unwrap();
        assert_eq!(
            result["candidates"][0]["from"]["epochMilliseconds"],
            cutoff.epoch()
        );
    }
}
