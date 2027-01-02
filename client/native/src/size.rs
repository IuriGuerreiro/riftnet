pub fn even(width: i32, height: i32) -> (u32, u32) {
    let even = |v: i32| (v.max(2) & !1) as u32;
    (even(width), even(height))
}

pub fn fit((width, height): (u32, u32), max_pixels: u32) -> (u32, u32) {
    let scale = (f64::from(width) * f64::from(height) / f64::from(max_pixels.max(1))).sqrt();
    if max_pixels == 0 || scale <= 1.0 {
        return (width, height);
    }
    let shrink = |v: u32| ((f64::from(v) / scale + 0.01) as u32 & !1).max(2);
    (shrink(width), shrink(height))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn shrinks_to_the_stream_size_and_keeps_the_shape() {
        let hd = 1920 * 1080;
        assert_eq!(fit((3840, 2160), hd), (1920, 1080));
        assert_eq!(fit((2560, 1440), hd), (1920, 1080));
        assert_eq!(fit((3840, 2160), 2560 * 1440), (2560, 1440));
        assert_eq!(fit((3440, 1440), hd), (2224, 930));
        assert_eq!(fit((1280, 720), hd), (1280, 720));
        assert_eq!(fit((3840, 2160), 0), (3840, 2160));
        assert_eq!(fit((2160, 3840), hd), (1080, 1920));
        assert_eq!(fit((5120, 1440), hd), (2714, 762));
        assert_eq!(fit((100, 100), hd), (100, 100));
        assert_eq!(fit((3841, 2161), hd), (1918, 1080));
        assert_eq!(even(1921, 1081), (1920, 1080));
        assert_eq!(even(1, 0), (2, 2));
    }
}
