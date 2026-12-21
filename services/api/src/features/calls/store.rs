use std::collections::HashMap;
use std::sync::Mutex;

use super::models::{Call, CallState, Participant};

#[derive(Debug, PartialEq, Eq)]
pub(super) enum AddError {
    NotFound,
    AlreadyIn,
}

pub(super) struct Withdrawn {
    pub left_call: bool,
    pub user_ids: Vec<i64>,
    pub peer_ids: Vec<u64>,
}

#[derive(Default)]
pub(super) struct CallStore {
    calls: Mutex<HashMap<i64, Call>>,
}

impl CallStore {
    pub fn get(&self, call_id: i64) -> Option<Call> {
        self.calls.lock().unwrap().get(&call_id).cloned()
    }

    pub fn insert_if_none(&self, call: Call) -> Result<Call, i64> {
        let mut calls = self.calls.lock().unwrap();
        if let Some(existing) = calls
            .values()
            .find(|c| c.conversation_id == call.conversation_id)
        {
            return Err(existing.id);
        }
        calls.insert(call.id, call.clone());
        Ok(call)
    }

    pub fn update<T>(
        &self,
        call_id: i64,
        change: impl FnOnce(&mut Call) -> T,
    ) -> Option<(Call, T)> {
        let mut calls = self.calls.lock().unwrap();
        let call = calls.get_mut(&call_id)?;
        let result = change(call);
        call.revision += 1;
        Some((call.clone(), result))
    }

    pub fn add_participant(
        &self,
        call_id: i64,
        p: Participant,
        activate: bool,
    ) -> Result<Call, AddError> {
        let mut calls = self.calls.lock().unwrap();
        let call = calls.get_mut(&call_id).ok_or(AddError::NotFound)?;
        if !call.can_enter(p.user_id) {
            return Err(AddError::NotFound);
        }
        if call.participants.iter().any(|x| x.user_id == p.user_id) {
            return Err(AddError::AlreadyIn);
        }
        call.participants.push(p);
        call.settle();
        call.revision += 1;
        if activate {
            call.state = CallState::Active;
        }
        Ok(call.clone())
    }

    pub fn remove_if(&self, call_id: i64, condition: impl FnOnce(&Call) -> bool) -> Option<Call> {
        let mut calls = self.calls.lock().unwrap();
        if !condition(calls.get(&call_id)?) {
            return None;
        }
        calls.remove(&call_id)
    }

    pub fn withdraw_member(&self, conversation_id: i64, user_id: i64) -> Option<(Call, Withdrawn)> {
        let mut calls = self.calls.lock().unwrap();
        let call = calls.values_mut().find(|call| {
            call.conversation_id == conversation_id && call.member_ids.contains(&user_id)
        })?;
        call.member_ids.retain(|id| *id != user_id);
        let left_call = call.participants.iter().any(|p| p.user_id == user_id);
        let (mut user_ids, mut participants) = call.take_guests(|g| g.added_by == user_id);
        user_ids.push(user_id);
        participants.extend(call.participants.extract_if(.., |p| p.user_id == user_id));
        call.settle();
        call.revision += 1;
        let withdrawn = Withdrawn {
            left_call,
            user_ids,
            peer_ids: participants.iter().map(|p| p.peer_id).collect(),
        };
        Some((call.clone(), withdrawn))
    }

    pub fn participant_calls(&self, matches: impl Fn(&Participant) -> bool) -> Vec<i64> {
        self.calls
            .lock()
            .unwrap()
            .values()
            .filter(|c| c.participants.iter().any(&matches))
            .map(|c| c.id)
            .collect()
    }

    pub fn invited(&self, user_id: i64) -> Vec<Call> {
        let calls = self.calls.lock().unwrap();
        calls
            .values()
            .filter(|c| c.is_guest(user_id))
            .cloned()
            .collect()
    }

    pub fn between(&self, a: i64, b: i64) -> Vec<(i64, i64)> {
        self.calls
            .lock()
            .unwrap()
            .values()
            .filter(|c| {
                c.member_ids.len() == 2 && c.member_ids.contains(&a) && c.member_ids.contains(&b)
            })
            .map(|c| (c.id, c.conversation_id))
            .collect()
    }
}
