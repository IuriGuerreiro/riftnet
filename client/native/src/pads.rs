use napi::bindgen_prelude::*;
use napi_derive::napi;
use share_play::pad_setup::{self, InstallResult};

#[napi(object)]
pub struct PadReport {
    pub slots: Vec<u32>,
    pub median_ms: f64,
    pub worst_ms: f64,
}

#[napi]
pub fn pad_driver_installed() -> Result<bool> {
    pad_setup::installed().map_err(crate::err)
}

#[napi]
pub fn pad_driver_install_elevated() -> u32 {
    pad_setup::install_elevated()
}

pub struct Install(String);

impl Task for Install {
    type Output = InstallResult;
    type JsValue = String;
    fn compute(&mut self) -> Result<Self::Output> {
        pad_setup::install(&self.0).map_err(crate::err)
    }
    fn resolve(&mut self, _: Env, result: Self::Output) -> Result<Self::JsValue> {
        Ok(match result {
            InstallResult::Ready => "ready",
            InstallResult::Declined => "declined",
            InstallResult::RestartNeeded => "restart_needed",
        }
        .to_owned())
    }
}

#[napi]
pub fn pad_driver_install(helper_args: String) -> AsyncTask<Install> {
    AsyncTask::new(Install(helper_args))
}

pub struct Test;

impl Task for Test {
    type Output = pad_setup::TestReport;
    type JsValue = PadReport;
    fn compute(&mut self) -> Result<Self::Output> {
        pad_setup::test().map_err(crate::err)
    }
    fn resolve(&mut self, _: Env, report: Self::Output) -> Result<Self::JsValue> {
        Ok(PadReport {
            slots: report.slots.to_vec(),
            median_ms: report.median_ms,
            worst_ms: report.worst_ms,
        })
    }
}

#[napi]
pub fn pad_test() -> AsyncTask<Test> {
    AsyncTask::new(Test)
}
