use std::collections::HashMap;
use std::sync::Mutex;
use std::sync::atomic::{AtomicUsize, Ordering};

use async_trait::async_trait;

use super::models::{ConversationRecord, Kind};
use super::repository::ConversationRepo;
use crate::common::error::RepoError;

#[derive(Default)]
pub(crate) struct FakeConversations {
    pub rows: Mutex<HashMap<i64, ConversationRecord>>,
    pub gets: AtomicUsize,
    nonces: Mutex<HashMap<(i64, String), i64>>,
}

impl FakeConversations {
    pub fn dm(id: i64, members: Vec<i64>) -> Self {
        Self::default().with(id, Kind::Dm, members)
    }

    pub fn with(self, id: i64, kind: Kind, member_ids: Vec<i64>) -> Self {
        self.rows.lock().unwrap().insert(
            id,
            ConversationRecord {
                id,
                kind,
                member_ids,
                last_seq: 0,
                name: String::new(),
                last_message_at: 0,
            },
        );
        self
    }
}

#[async_trait]
impl ConversationRepo for FakeConversations {
    async fn get_or_create_dm(
        &self,
        _: i64,
        _: i64,
        _: i64,
    ) -> Result<ConversationRecord, RepoError> {
        unimplemented!()
    }
    async fn list_for_user(&self, user: i64) -> Result<Vec<ConversationRecord>, RepoError> {
        let rows = self.rows.lock().unwrap();
        let mut out: Vec<_> = rows
            .values()
            .filter(|r| r.member_ids.contains(&user))
            .cloned()
            .collect();
        out.sort_by_key(|r| std::cmp::Reverse(r.id));
        Ok(out)
    }
    async fn get(&self, id: i64) -> Result<Option<ConversationRecord>, RepoError> {
        self.gets.fetch_add(1, Ordering::SeqCst);
        Ok(self.rows.lock().unwrap().get(&id).cloned())
    }
    async fn next_seq(&self, id: i64) -> Result<i64, RepoError> {
        let mut rows = self.rows.lock().unwrap();
        let row = rows.get_mut(&id).unwrap();
        row.last_seq += 1;
        Ok(row.last_seq)
    }
    async fn create_group(&self, group: &ConversationRecord) -> Result<(), RepoError> {
        self.rows.lock().unwrap().insert(group.id, group.clone());
        Ok(())
    }
    async fn set_members(
        &self,
        id: i64,
        expected: &[i64],
        new_members: &[i64],
    ) -> Result<bool, RepoError> {
        let mut rows = self.rows.lock().unwrap();
        let row = rows.get_mut(&id).unwrap();
        if row.member_ids != expected {
            return Ok(false);
        }
        row.member_ids = new_members.to_vec();
        Ok(true)
    }
    async fn rename(&self, id: i64, name: &str) -> Result<(), RepoError> {
        self.rows.lock().unwrap().get_mut(&id).unwrap().name = name.into();
        Ok(())
    }
    async fn claim_group_nonce(
        &self,
        user: i64,
        nonce: &str,
        new_id: i64,
    ) -> Result<(i64, bool), RepoError> {
        let mut nonces = self.nonces.lock().unwrap();
        match nonces.get(&(user, nonce.to_string())) {
            Some(id) => Ok((*id, false)),
            None => {
                nonces.insert((user, nonce.to_string()), new_id);
                Ok((new_id, true))
            }
        }
    }
}
