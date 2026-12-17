use std::collections::HashMap;
use std::sync::Mutex;

use super::models::{Call, CallState, Participant};

#[derive(Debug, PartialEq, Eq)]
pub(super) enum AddError {
    NotFound,
    AlreadyIn,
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
        if !call.member_ids.contains(&p.user_id) {
            return Err(AddError::NotFound);
        }
        if call.participants.iter().any(|x| x.user_id == p.user_id) {
            return Err(AddError::AlreadyIn);
        }
        call.participants.push(p);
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

    pub fn withdraw_member(
        &self,
        conversation_id: i64,
        user_id: i64,
    ) -> Option<(Call, Option<Participant>)> {
        let mut calls = self.calls.lock().unwrap();
        let call = calls.values_mut().find(|call| {
            call.conversation_id == conversation_id && call.member_ids.contains(&user_id)
        })?;
        call.member_ids.retain(|id| *id != user_id);
        let participant = call
            .participants
            .iter()
            .position(|p| p.user_id == user_id)
            .map(|index| call.participants.remove(index));
        call.settle_control();
        call.revision += 1;
        Some((call.clone(), participant))
    }

    pub fn with_user(&self, user_id: i64) -> Vec<Call> {
        let mut calls: Vec<_> = self
            .calls
            .lock()
            .unwrap()
            .values()
            .filter(|c| c.participants.iter().any(|p| p.user_id == user_id))
            .cloned()
            .collect();
        calls.sort_by_key(|c| std::cmp::Reverse(c.id));
        calls
    }

    pub fn with_member(&self, user_id: i64) -> Vec<Call> {
        self.calls
            .lock()
            .unwrap()
            .values()
            .filter(|c| c.member_ids.contains(&user_id))
            .cloned()
            .collect()
    }

    pub fn with_connection(&self, connection_id: u64) -> Vec<Call> {
        let calls = self.calls.lock().unwrap();
        calls
            .values()
            .filter(|c| {
                c.participants
                    .iter()
                    .any(|p| p.connection_id == connection_id)
            })
            .cloned()
            .collect()
    }

    pub fn with_peer(&self, peer_id: u64) -> Vec<Call> {
        let calls = self.calls.lock().unwrap();
        calls
            .values()
            .filter(|c| c.participants.iter().any(|p| p.peer_id == peer_id))
            .cloned()
            .collect()
    }
}
