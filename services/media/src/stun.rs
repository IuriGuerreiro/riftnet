use std::net::{IpAddr, SocketAddr};

const HEADER: usize = 20;
const BINDING_REQUEST: [u8; 2] = [0x00, 0x01];
const BINDING_SUCCESS: [u8; 2] = [0x01, 0x01];
const MAGIC_COOKIE: [u8; 4] = [0x21, 0x12, 0xa4, 0x42];
const USERNAME: u16 = 0x0006;
const XOR_MAPPED_ADDRESS: u16 = 0x0020;

// INVARIANT: ICE checks carry USERNAME and belong to str0m; only bare "what is my address" requests are answered.
pub fn answer(packet: &[u8], source: SocketAddr) -> Option<Vec<u8>> {
    let (header, mut attributes) = packet.split_at_checked(HEADER)?;
    let length = usize::from(u16::from_be_bytes([header[2], header[3]]));
    if header[..2] != BINDING_REQUEST || header[4..8] != MAGIC_COOKIE || length != attributes.len()
    {
        return None;
    }
    while !attributes.is_empty() {
        let (head, rest) = attributes.split_at_checked(4)?;
        if u16::from_be_bytes([head[0], head[1]]) == USERNAME {
            return None;
        }
        let size = usize::from(u16::from_be_bytes([head[2], head[3]]));
        attributes = rest.get(size.next_multiple_of(4)..)?;
    }

    let mask = &header[4..];
    let (family, address) = match source.ip().to_canonical() {
        IpAddr::V4(ip) => (1, ip.octets().to_vec()),
        IpAddr::V6(ip) => (2, ip.octets().to_vec()),
    };
    let mut value = vec![0, family];
    value.extend(xor(&source.port().to_be_bytes(), mask));
    value.extend(xor(&address, mask));

    let mut reply = BINDING_SUCCESS.to_vec();
    reply.extend((value.len() as u16 + 4).to_be_bytes());
    reply.extend(mask);
    reply.extend(XOR_MAPPED_ADDRESS.to_be_bytes());
    reply.extend((value.len() as u16).to_be_bytes());
    reply.extend(value);
    Some(reply)
}

fn xor<'a>(bytes: &'a [u8], mask: &'a [u8]) -> impl Iterator<Item = u8> + 'a {
    bytes.iter().zip(mask).map(|(b, m)| b ^ m)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn request(attributes: &[u8]) -> Vec<u8> {
        let mut p = BINDING_REQUEST.to_vec();
        p.extend((attributes.len() as u16).to_be_bytes());
        p.extend(MAGIC_COOKIE);
        p.extend(*b"\xb7\xe7\xa7\x01\xbc\x34\xd6\x86\xfa\x87\xdf\xae");
        p.extend(attributes);
        p
    }

    #[test]
    fn answers_with_the_rfc_5769_addresses() {
        let v4 = answer(&request(&[]), "192.0.2.1:32853".parse().unwrap()).unwrap();
        assert_eq!(v4[..4], [0x01, 0x01, 0, 12]);
        assert_eq!(v4[4..20], request(&[])[4..20]);
        assert_eq!(
            v4[20..],
            *b"\x00\x20\x00\x08\x00\x01\xa1\x47\xe1\x12\xa6\x43"
        );

        let v6 = "[2001:db8:1234:5678:11:2233:4455:6677]:32853"
            .parse()
            .unwrap();
        let v6 = answer(&request(&[]), v6).unwrap();
        assert_eq!(
            v6[20..],
            *b"\x00\x20\x00\x14\x00\x02\xa1\x47\x01\x13\xa9\xfa\xa5\xd3\xf1\x79\xbc\x25\xf4\xb5\xbe\xd2\xb9\xd9"
        );
    }

    #[test]
    fn leaves_ice_checks_and_other_packets_alone() {
        let from = "192.0.2.1:32853".parse().unwrap();
        assert!(answer(&request(b"\x80\x22\x00\x03abc\x00"), from).is_some());
        assert_eq!(answer(&request(b"\x00\x06\x00\x03a:b\x00"), from), None);
        assert_eq!(answer(&request(b"\x80\x22\x00\x09abc\x00"), from), None);
        assert_eq!(answer(&request(&[])[..19], from), None);
        assert_eq!(answer(&[22; 40], from), None);
        let mut reply = request(&[]);
        reply[0] = 1;
        assert_eq!(answer(&reply, from), None);
    }
}
