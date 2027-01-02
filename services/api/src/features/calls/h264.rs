#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, PartialOrd, Ord)]
pub enum H264 {
    #[default]
    None = 0,
    Main = 1,
    High = 2,
}

impl H264 {
    // INVARIANT: baseline never counts. Chrome encodes it on the processor, worse than VP8.
    pub fn offered(sdp: &str) -> Self {
        let profiles: Vec<u32> = sdp.lines().filter_map(profile).collect();
        let main = profiles.iter().any(|p| p & 0xffaf == 0x4d00);
        match (main, profiles.contains(&0x6400)) {
            (true, true) => Self::High,
            (true, false) => Self::Main,
            _ => Self::None,
        }
    }
}

fn profile(line: &str) -> Option<u32> {
    let (_, params) = line.strip_prefix("a=fmtp:")?.split_once(' ')?;
    let param = |key: &str| {
        params
            .split(';')
            .filter_map(|p| p.trim().split_once('='))
            .find_map(|(k, v)| (k == key).then_some(v))
    };
    let id = param("profile-level-id").filter(|_| param("packetization-mode") == Some("1"))?;
    Some(u32::from_str_radix(id, 16).ok()? >> 8)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn offer(formats: &[(u8, &str)]) -> String {
        let mut sdp = String::from("v=0\r\na=fmtp:111 minptime=10;useinbandfec=1\r\n");
        for (mode, id) in formats {
            sdp += &format!("a=fmtp:96 packetization-mode={mode};profile-level-id={id}\r\n");
        }
        sdp
    }

    #[test]
    fn real_browsers() {
        let windows = offer(&[(1, "42e01f"), (1, "4d001f"), (0, "4d001f"), (1, "64001f")]);
        assert_eq!(H264::offered(&windows), H264::High);
        let linux = offer(&[(1, "42001f"), (1, "42e01f"), (1, "4d001f")]);
        assert_eq!(H264::offered(&linux), H264::Main);
        let baseline = offer(&[(1, "640c1f"), (1, "42e01f")]);
        assert_eq!(H264::offered(&baseline), H264::None);
    }

    #[test]
    fn needs_main_in_packetization_mode_1() {
        for format in [(0, "4d001f"), (1, "64001f"), (1, "4d801f"), (1, "oops")] {
            assert_eq!(H264::offered(&offer(&[format])), H264::None);
        }
        assert_eq!(H264::offered("offer"), H264::None);
    }
}
