use std::collections::BTreeMap;

use protocol::v1::{Encryption, Message, User};

use super::models::{Preview, Push, conversation_tag, friend_request_tag};

const APP_NAME: &str = "Riftnet";
const MAX_BODY_CHARS: usize = 140;

fn clip(text: &str) -> String {
    let flat = text.split_whitespace().collect::<Vec<_>>().join(" ");
    if flat.chars().count() <= MAX_BODY_CHARS {
        return flat;
    }
    let mut short: String = flat.chars().take(MAX_BODY_CHARS - 1).collect();
    short.push('…');
    short
}

fn describe(message: &Message) -> String {
    if message.encryption() != Encryption::None {
        return "Sent an encrypted message".into();
    }
    let text = clip(&String::from_utf8_lossy(&message.content));
    match (text.is_empty(), message.attachments.len()) {
        (false, _) => text,
        (true, 0) => "New message".into(),
        (true, 1) => "Sent an attachment".into(),
        (true, n) => format!("Sent {n} attachments"),
    }
}

pub fn message(message: &Message, author: &str, group: Option<&str>, preview: Preview) -> Push {
    let title = match (preview, group) {
        (Preview::Hidden, _) => APP_NAME.into(),
        (_, Some(group)) => format!("{author} in {group}"),
        (_, None) => author.to_owned(),
    };
    let body = match preview {
        Preview::Hidden => "You have a new message".into(),
        Preview::Sender => "New message".into(),
        Preview::Full => describe(message),
    };
    Push {
        urgent: true,
        data: BTreeMap::from([
            ("kind", "message".into()),
            ("channelId", "messages".into()),
            ("tag", conversation_tag(message.conversation_id)),
            ("conversationId", message.conversation_id.to_string()),
            ("title", title),
            ("message", body),
        ]),
    }
}

pub fn friend_request(from: &User, preview: Preview) -> Push {
    let (title, body) = match preview {
        Preview::Hidden => (APP_NAME, "You have a new friend request"),
        _ => (display_name(from), "Sent you a friend request"),
    };
    Push {
        urgent: true,
        data: BTreeMap::from([
            ("kind", "friend_request".into()),
            ("channelId", "friend_requests".into()),
            ("tag", friend_request_tag(from.id)),
            ("title", title.into()),
            ("message", body.into()),
        ]),
    }
}

pub fn clear(tag: &str) -> Push {
    Push {
        urgent: false,
        data: BTreeMap::from([("kind", "clear".into()), ("tag", tag.into())]),
    }
}

fn display_name(user: &User) -> &str {
    if user.display_name.is_empty() {
        &user.username
    } else {
        &user.display_name
    }
}

#[cfg(test)]
mod tests {
    use protocol::v1::Attachment;

    use super::*;

    fn text(content: &str) -> Message {
        Message {
            conversation_id: 7,
            content: content.as_bytes().to_vec(),
            ..Default::default()
        }
    }

    fn shown(push: &Push) -> (&str, &str) {
        (&push.data["title"], &push.data["message"])
    }

    #[test]
    fn preview_decides_what_leaves_the_server() {
        let m = text("the  secret\nplan");
        let full = message(&m, "Ana", Some("Raid"), Preview::Full);
        assert_eq!(shown(&full), ("Ana in Raid", "the secret plan"));
        let sender = message(&m, "Ana", None, Preview::Sender);
        assert_eq!(shown(&sender), ("Ana", "New message"));
        let hidden = message(&m, "Ana", Some("Raid"), Preview::Hidden);
        assert_eq!(shown(&hidden), ("Riftnet", "You have a new message"));
        assert!(!format!("{sender:?}{hidden:?}").contains("secret"));
        assert!(!format!("{hidden:?}").contains("Ana"));
        assert_eq!(full.data["tag"], "conv:7");
    }

    #[test]
    fn encrypted_text_is_never_sent() {
        let m = Message {
            encryption: Encryption::Mls as i32,
            ..text("ciphertext")
        };
        let push = message(&m, "Ana", None, Preview::Full);
        assert_eq!(push.data["message"], "Sent an encrypted message");
    }

    #[test]
    fn long_text_is_cut_and_files_are_counted() {
        let long = message(&text(&"é".repeat(500)), "Ana", None, Preview::Full);
        assert_eq!(long.data["message"].chars().count(), MAX_BODY_CHARS);
        assert!(long.data["message"].ends_with('…'));
        let files = Message {
            attachments: vec![Attachment::default(); 2],
            ..text("")
        };
        let push = message(&files, "Ana", None, Preview::Full);
        assert_eq!(push.data["message"], "Sent 2 attachments");
    }

    #[test]
    fn friend_request_names_the_sender_unless_hidden() {
        let ana = User {
            id: 3,
            username: "ana".into(),
            ..Default::default()
        };
        assert_eq!(shown(&friend_request(&ana, Preview::Full)).0, "ana");
        assert_eq!(shown(&friend_request(&ana, Preview::Hidden)).0, "Riftnet");
    }
}
