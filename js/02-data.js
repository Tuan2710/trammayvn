    // =========================================================================
    // 1. CƠ SỞ DỮ LIỆU 48 ĐIỂM TREKKING & SĂN ẢNH VIỆT NAM
    // =========================================================================
    const VIETNAM_SPOTS = [
        // --- MIỀN BẮC: CÁC ĐỈNH TREKKING & SĂN MÂY HUYỀN THOẠI ---
        { name: "Tà Xùa - Sống lưng khủng long (Sơn La)", short: "Tà Xùa", region: "north", isTrek: true, elevHint: "1.680m • Săn mây", topoType: "saddle_ridge", windAspect: 115, valLat: 21.281, valLon: 104.462, lat: 21.3132, lon: 104.4336, bortle: 3.3, elev: 1680, valElev: 950 },
        { name: "Đỉnh Fansipan - Nóc nhà Đông Dương (Lào Cai)", short: "Fansipan", region: "north", isTrek: true, elevHint: "3.143m • Trekking", topoType: "high_ridge", windAspect: 95, valLat: 22.328, valLon: 103.828, lat: 22.3033, lon: 103.7750, bortle: 3.4, elev: 3143, valElev: 1450 },
        { name: "Đỉnh Pu Ta Leng (Lai Châu)", short: "Pu Ta Leng", region: "north", isTrek: true, elevHint: "3.049m • Trekking", topoType: "high_ridge", windAspect: 105, valLat: 22.445, valLon: 103.658, lat: 22.4231, lon: 103.6036, bortle: 2.3, elev: 3049, valElev: 1180 },
        { name: "Đỉnh Pu Si Lung - Biên giới (Lai Châu)", short: "Pu Si Lung", region: "north", isTrek: true, elevHint: "3.083m • Trekking", topoType: "high_ridge", windAspect: 120, valLat: 22.585, valLon: 102.825, lat: 22.6258, lon: 102.7875, bortle: 2.0, elev: 3083, valElev: 950 },
        { name: "Đỉnh Bạch Mộc Lương Tử / Ky Quan San (Lào Cai)", short: "Ky Quan San", region: "north", isTrek: true, elevHint: "3.046m • Trekking", topoType: "high_ridge", windAspect: 90, valLat: 22.525, valLon: 103.642, lat: 22.5083, lon: 103.5889, bortle: 2.4, elev: 3046, valElev: 1250 },
        { name: "Đỉnh Khang Su Văn (Lai Châu)", short: "Khang Su Văn", region: "north", isTrek: true, elevHint: "3.012m • Trekking", topoType: "high_ridge", windAspect: 110, valLat: 22.705, valLon: 103.475, lat: 22.7333, lon: 103.4333, bortle: 2.2, elev: 3012, valElev: 1100 },
        { name: "Đỉnh Tà Chì Nhù - Đại dương mây (Yên Bái)", short: "Tà Chì Nhù", region: "north", isTrek: true, elevHint: "2.979m • Trekking", topoType: "high_ridge", windAspect: 125, valLat: 21.544, valLon: 104.355, lat: 21.5707, lon: 104.3065, bortle: 2.6, elev: 2979, valElev: 1120 },
        { name: "Đỉnh Nhìu Cồ San - Sừng trâu (Lào Cai)", short: "Nhìu Cồ San", region: "north", isTrek: true, elevHint: "2.965m • Trekking", topoType: "high_ridge", windAspect: 95, valLat: 22.605, valLon: 103.648, lat: 22.5833, lon: 103.6000, bortle: 2.4, elev: 2965, valElev: 1320 },
        { name: "Đỉnh Lùng Cúng - Mù Cang Chải (Yên Bái)", short: "Lùng Cúng", region: "north", isTrek: true, elevHint: "2.913m • Trekking", topoType: "high_ridge", windAspect: 110, valLat: 21.8707, valLon: 104.2758, lat: 21.9024, lon: 104.2308, bortle: 2.3, elev: 2913, valElev: 1150 },
        { name: "Đỉnh Nam Kang Ho Tao (Lai Châu)", short: "Nam Kang Ho Tao", region: "north", isTrek: true, elevHint: "2.881m • Trekking", topoType: "high_ridge", windAspect: 115, valLat: 22.24, valLon: 103.725, lat: 22.2667, lon: 103.6833, bortle: 2.5, elev: 2881, valElev: 1050 },
        { name: "Đỉnh Tả Liên Sơn - Rừng cổ tích (Lai Châu)", short: "Tả Liên Sơn", region: "north", isTrek: true, elevHint: "2.996m • Trekking", topoType: "high_ridge", windAspect: 100, valLat: 22.482, valLon: 103.605, lat: 22.4583, lon: 103.5583, bortle: 2.4, elev: 2996, valElev: 1120 },
        { name: "Đỉnh Ngũ Chỉ Sơn - Bát Xát (Lào Cai)", short: "Ngũ Chỉ Sơn", region: "north", isTrek: true, elevHint: "2.858m • Trekking", topoType: "high_ridge", windAspect: 90, valLat: 22.448, valLon: 103.788, lat: 22.4250, lon: 103.7417, bortle: 2.8, elev: 2858, valElev: 1380 },
        { name: "Đỉnh Lảo Thẩn - Nóc nhà Y Tý (Lào Cai)", short: "Lảo Thẩn", region: "north", isTrek: true, elevHint: "2.860m • Trekking", topoType: "high_ridge", windAspect: 95, valLat: 22.635, valLon: 103.692, lat: 22.6104, lon: 103.6865, bortle: 2.4, elev: 2860, valElev: 1480 },
        { name: "Đỉnh Phu Sa Phìn - Tà Xùa (Yên Bái)", short: "Phu Sa Phìn", region: "north", isTrek: true, elevHint: "2.868m • Trekking", topoType: "high_ridge", windAspect: 115, valLat: 21.3820, valLon: 104.3580, lat: 21.4088, lon: 104.3256, bortle: 2.7, elev: 2868, valElev: 1180 },
        { name: "Đỉnh Samu / U Bò - Bắc Yên (Sơn La)", short: "Đỉnh Samu", region: "north", isTrek: true, elevHint: "2.756m • Trekking", topoType: "high_ridge", windAspect: 115, valLat: 21.3329, valLon: 104.4713, lat: 21.3542, lon: 104.4300, bortle: 2.9, elev: 2756, valElev: 1080 },
        { name: "Đỉnh Pú Luông (Thanh Hóa)", short: "Pú Luông", region: "north", isTrek: true, elevHint: "1.700m • Trekking", topoType: "saddle_ridge", windAspect: 110, valLat: 20.4512, valLon: 105.1270, lat: 20.4775, lon: 105.0883, bortle: 3.1, elev: 1700, valElev: 420 },
        { name: "Đỉnh Pha Luông - Mộc Châu (Sơn La)", short: "Pha Luông", region: "north", isTrek: true, elevHint: "2.000m • Trekking", topoType: "saddle_ridge", windAspect: 125, valLat: 20.662, valLon: 104.678, lat: 20.6725, lon: 104.6350, bortle: 2.8, elev: 2000, valElev: 880 },
        { name: "Đỉnh Tây Côn Lĩnh (Hà Giang)", short: "Tây Côn Lĩnh", region: "north", isTrek: true, elevHint: "2.427m • Trekking", topoType: "high_ridge", windAspect: 130, valLat: 22.745, valLon: 104.845, lat: 22.8017, lon: 104.8058, bortle: 2.4, elev: 2427, valElev: 680 },
        { name: "Đỉnh Chiêu Lầu Thi - Hoàng Su Phì (Hà Giang)", short: "Chiêu Lầu Thi", region: "north", isTrek: true, elevHint: "2.402m • Trekking", topoType: "high_ridge", windAspect: 135, valLat: 22.6264, valLon: 104.6418, lat: 22.6617, lon: 104.6031, bortle: 2.4, elev: 2402, valElev: 780 },
        { name: "Đỉnh Yên Tử - Chùa Đồng (Quảng Ninh)", short: "Yên Tử", region: "north", isTrek: true, elevHint: "1.068m • Trekking", topoType: "isolated_peak", windAspect: 120, valLat: 21.125, valLon: 106.748, lat: 21.1597, lon: 106.7186, bortle: 4.5, elev: 1068, valElev: 140 },
        { name: "Đỉnh Bình Liêu - Sống lưng khủng long (Quảng Ninh)", short: "Bình Liêu", region: "north", isTrek: true, elevHint: "1.300m • Trekking", topoType: "saddle_ridge", windAspect: 130, valLat: 21.552, valLon: 107.515, lat: 21.5833, lon: 107.4833, bortle: 2.8, elev: 1300, valElev: 280 },
        { name: "Đồi chè Long Cốc - Tân Sơn (Phú Thọ)", short: "Long Cốc", region: "north", isTrek: false, elevHint: "320m • Đồi chè", topoType: "valley_basin", windAspect: 120, valLat: 21.132, valLon: 105.192, lat: 21.1489, lon: 105.1614, bortle: 4.2, elev: 320, valElev: 110 },
        { name: "Đèo Khau Phạ - Mù Cang Chải (Yên Bái)", short: "Khau Phạ", region: "north", isTrek: false, elevHint: "1.380m • Đèo cao", topoType: "saddle_ridge", windAspect: 115, valLat: 21.732, valLon: 104.305, lat: 21.7750, lon: 104.2717, bortle: 3.1, elev: 1380, valElev: 650 },
        { name: "Y Tý - Bát Xát (Lào Cai)", short: "Y Tý", region: "north", isTrek: false, elevHint: "1.920m • Săn mây", topoType: "valley_basin", windAspect: 90, valLat: 22.645, valLon: 103.662, lat: 22.6347, lon: 103.6064, bortle: 2.5, elev: 1920, valElev: 980 },
        { name: "Đèo Ô Quy Hồ - Sa Pa (Lào Cai)", short: "Ô Quy Hồ", region: "north", isTrek: false, elevHint: "2.035m • Đèo cao", topoType: "saddle_ridge", windAspect: 105, valLat: 22.342, valLon: 103.822, lat: 22.3533, lon: 103.7750, bortle: 4.1, elev: 2035, valElev: 1150 },
        { name: "Đèo Mã Pí Lèng - Đồng Văn (Hà Giang)", short: "Mã Pí Lèng", region: "north", isTrek: false, elevHint: "1.480m • Hẻm vực", topoType: "valley_basin", windAspect: 120, valLat: 23.262, valLon: 105.398, lat: 23.2408, lon: 105.4108, bortle: 2.2, elev: 1480, valElev: 480 },
        { name: "Ba Quảng - Hạ Lang (Cao Bằng)", short: "Ba Quảng", region: "north", isTrek: false, elevHint: "820m • Đồi cỏ cháy", topoType: "valley_basin", windAspect: 115, valLat: 22.695, valLon: 106.718, lat: 22.7167, lon: 106.6833, bortle: 2.4, elev: 820, valElev: 390 },
        { name: "Đỉnh Phia Oắc (Cao Bằng)", short: "Phia Oắc", region: "north", isTrek: true, elevHint: "1.931m • Băng giá", topoType: "isolated_peak", windAspect: 65, valLat: 22.588, valLon: 105.902, lat: 22.6167, lon: 105.8667, bortle: 2.6, elev: 1931, valElev: 720 },
        { name: "Đỉnh Mẫu Sơn (Lạng Sơn)", short: "Mẫu Sơn", region: "north", isTrek: false, elevHint: "1.541m • Núi cao", topoType: "isolated_peak", windAspect: 60, valLat: 21.825, valLon: 106.995, lat: 21.8433, lon: 106.9800, bortle: 3.6, elev: 1541, valElev: 410 },
        { name: "Tam Đảo (Vĩnh Phúc)", short: "Tam Đảo", region: "north", isTrek: true, elevHint: "1.120m • 3 Đỉnh", topoType: "isolated_peak", windAspect: 135, valLat: 21.425, valLon: 105.612, lat: 21.4567, lon: 105.6436, bortle: 5.2, elev: 1120, valElev: 180 },

        // --- 6 ĐIỂM SĂN MÂY MIỀN BẮC BỔ SUNG (TÂY BẮC & ĐÔNG BẮC DỄ TIẾP CẬN) ---
        { name: "Hang Kia - Pà Cò (Mai Châu, Hòa Bình)", short: "Hang Kia", region: "north", isTrek: false, elevHint: "1.250m • Săn mây", topoType: "saddle_ridge", windAspect: 120, valLat: 20.6780, valLon: 105.0950, lat: 20.6574, lon: 105.0629, bortle: 3.1, elev: 1250, valElev: 620 },
        { name: "Đèo Pha Đin (Sơn La - Điện Biên)", short: "Đèo Pha Đin", region: "north", isTrek: false, elevHint: "1.648m • Đèo cao", topoType: "saddle_ridge", windAspect: 110, valLat: 21.5850, valLon: 103.5680, lat: 21.5656, lon: 103.5347, bortle: 2.8, elev: 1648, valElev: 680 },
        { name: "Cổng Trời Quản Bạ (Hà Giang)", short: "Quản Bạ", region: "north", isTrek: false, elevHint: "1.500m • Săn mây", topoType: "saddle_ridge", windAspect: 125, valLat: 23.0680, valLon: 105.0180, lat: 23.0493, lon: 104.9927, bortle: 2.6, elev: 1500, valElev: 880 },
        { name: "Đỉnh Phượng Hoàng (Uông Bí, Quảng Ninh)", short: "Phượng Hoàng", region: "north", isTrek: false, elevHint: "495m • Đồi cỏ", topoType: "isolated_peak", windAspect: 130, valLat: 21.1150, valLon: 106.9350, lat: 21.1345, lon: 106.9128, bortle: 4.8, elev: 495, valElev: 85 },
        { name: "Cao nguyên Đồng Cao (Sơn Động, Bắc Giang)", short: "Đồng Cao", region: "north", isTrek: false, elevHint: "680m • Thảo nguyên", topoType: "saddle_ridge", windAspect: 125, valLat: 21.3850, valLon: 106.8650, lat: 21.4084, lon: 106.8875, bortle: 3.4, elev: 680, valElev: 180 },
        { name: "Núi Mắt Thần - Hồ Thang Hen (Cao Bằng)", short: "Núi Mắt Thần", region: "north", isTrek: false, elevHint: "760m • Thung lũng", topoType: "valley_basin", windAspect: 115, valLat: 22.6760, valLon: 106.2560, lat: 22.6815, lon: 106.2471, bortle: 2.6, elev: 760, valElev: 650 },

        // --- MIỀN TRUNG & TÂY NGUYÊN: TREKKING ĐẠI NGÀN & CỰC ĐÔNG ---
        { name: "Đỉnh Ngọc Linh - Mái nhà Tây Nguyên (Kon Tum)", short: "Ngọc Linh", region: "central", isTrek: true, elevHint: "2.598m • Trekking", topoType: "high_ridge", windAspect: 85, valLat: 15.085, valLon: 108.035, lat: 15.0692, lon: 107.9750, bortle: 2.1, elev: 2598, valElev: 920 },
        { name: "Đỉnh Chư Yang Sin (Đắk Lắk)", short: "Chư Yang Sin", region: "central", isTrek: true, elevHint: "2.442m • Trekking", topoType: "high_ridge", windAspect: 90, valLat: 12.425, valLon: 108.482, lat: 12.4063, lon: 108.4242, bortle: 2.3, elev: 2442, valElev: 680 },
        { name: "Đỉnh Bidoup - Nóc nhà Lâm Đồng (Lâm Đồng)", short: "Đỉnh Bidoup", region: "central", isTrek: true, elevHint: "2.287m • Trekking", topoType: "high_ridge", windAspect: 95, valLat: 12.065, valLon: 108.695, lat: 12.0908, lon: 108.6625, bortle: 2.8, elev: 2287, valElev: 1420 },
        { name: "Đỉnh Langbiang - Lạc Dương (Lâm Đồng)", short: "Langbiang", region: "central", isTrek: true, elevHint: "2.167m • Trekking", topoType: "isolated_peak", windAspect: 110, valLat: 12.0087, valLon: 108.419, lat: 12.0289, lon: 108.4660, bortle: 4.8, elev: 2167, valElev: 1450 },
        { name: "Cung Tà Năng - Phan Dũng (Lâm Đồng - Bình Thuận)", short: "Tà Năng", region: "central", isTrek: true, elevHint: "1.160m • Đồi cỏ", topoType: "saddle_ridge", windAspect: 125, valLat: 11.502, valLon: 108.568, lat: 11.5333, lon: 108.5333, bortle: 2.5, elev: 1160, valElev: 460 },
        { name: "Đỉnh Bạch Mã (Thừa Thiên Huế)", short: "Bạch Mã", region: "central", isTrek: true, elevHint: "1.450m • Trekking", topoType: "isolated_peak", windAspect: 65, valLat: 16.225, valLon: 107.888, lat: 16.1967, lon: 107.8550, bortle: 3.1, elev: 1450, valElev: 180 },
        { name: "Núi Bà Đen - Nóc nhà Nam Bộ (Tây Ninh)", short: "Núi Bà Đen", region: "central", isTrek: true, elevHint: "986m • Trekking", topoType: "isolated_peak", windAspect: 135, valLat: 11.342, valLon: 106.142, lat: 11.3733, lon: 106.1739, bortle: 5.5, elev: 986, valElev: 45 },
        { name: "Núi Chứa Chan - Gia Lào (Đồng Nai)", short: "Chứa Chan", region: "central", isTrek: true, elevHint: "837m • Trekking", topoType: "isolated_peak", windAspect: 130, valLat: 10.915, valLon: 107.345, lat: 10.9467, lon: 107.3750, bortle: 4.8, elev: 837, valElev: 120 },
        { name: "Đồi Đa Phú - Đà Lạt (Lâm Đồng)", short: "Đồi Đa Phú", region: "central", isTrek: false, elevHint: "1.620m • Săn mây", topoType: "valley_basin", windAspect: 110, valLat: 11.965, valLon: 108.442, lat: 11.9850, lon: 108.4150, bortle: 6.2, elev: 1620, valElev: 1380 },
        { name: "Cầu Đất - Đà Lạt (Lâm Đồng)", short: "Cầu Đất", region: "central", isTrek: false, elevHint: "1.650m • Đồi chè", topoType: "valley_basin", windAspect: 100, valLat: 11.8634, valLon: 108.5921, lat: 11.8787, lon: 108.5608, bortle: 5.4, elev: 1650, valElev: 1250 },
        { name: "Mũi Điện - Đại Lãnh (Phú Yên)", short: "Mũi Điện", region: "central", isTrek: false, elevHint: "110m • Cực Đông", topoType: "isolated_peak", windAspect: 90, valLat: 12.8789, valLon: 109.425, lat: 12.8964, lon: 109.4568, bortle: 3.2, elev: 110, valElev: 5 },
        { name: "Hang Rái - Vĩnh Hy (Ninh Thuận)", short: "Hang Rái", region: "central", isTrek: false, elevHint: "45m • Milky Way", topoType: "isolated_peak", windAspect: 95, valLat: 11.6900, valLon: 109.1383, lat: 11.6900, lon: 109.1700, bortle: 2.8, elev: 45, valElev: 2 }
    ];

    const VN_LIGHT_SOURCES = [
        { name: "Hà Nội", lat: 21.0285, lon: 105.8542, radius: 65, maxBortle: 9.0 },
        { name: "TP. Hồ Chí Minh", lat: 10.8231, lon: 106.6297, radius: 75, maxBortle: 9.0 },
        { name: "Đà Nẵng", lat: 16.0544, lon: 108.2022, radius: 38, maxBortle: 8.5 },
        { name: "Hải Phòng", lat: 20.8449, lon: 106.6881, radius: 38, maxBortle: 8.2 },
        { name: "Cần Thơ", lat: 10.0452, lon: 105.7469, radius: 32, maxBortle: 7.8 },
        { name: "Đà Lạt (Vùng nhà kính nông nghiệp)", lat: 11.9404, lon: 108.4583, radius: 28, maxBortle: 7.5 },
        { name: "Nha Trang", lat: 12.2388, lon: 109.1967, radius: 26, maxBortle: 7.6 },
        { name: "Huế", lat: 16.4637, lon: 107.5909, radius: 24, maxBortle: 7.4 },
        { name: "Vinh", lat: 18.6796, lon: 105.6813, radius: 24, maxBortle: 7.4 },
        { name: "Hạ Long", lat: 20.9599, lon: 107.0425, radius: 25, maxBortle: 7.5 },
        { name: "Thái Nguyên", lat: 21.5672, lon: 105.8252, radius: 22, maxBortle: 7.2 },
        { name: "Việt Trì", lat: 21.3227, lon: 105.4020, radius: 20, maxBortle: 7.0 },
        { name: "Lào Cai & Hà Khẩu", lat: 22.4809, lon: 103.9755, radius: 20, maxBortle: 7.2 },
        { name: "Thị xã Sa Pa", lat: 22.3364, lon: 103.8438, radius: 12, maxBortle: 5.8 },
        { name: "TP. Sơn La", lat: 21.3256, lon: 103.9188, radius: 15, maxBortle: 6.2 },
        { name: "TP. Điện Biên Phủ", lat: 21.3860, lon: 103.0230, radius: 15, maxBortle: 6.2 },
        { name: "TP. Hà Giang", lat: 22.8026, lon: 104.9784, radius: 14, maxBortle: 6.0 },
        { name: "TP. Cao Bằng", lat: 22.6663, lon: 106.2522, radius: 14, maxBortle: 6.0 },
        { name: "TP. Lạng Sơn", lat: 21.8537, lon: 106.7615, radius: 16, maxBortle: 6.4 },
        { name: "Buôn Ma Thuột", lat: 12.6667, lon: 108.0500, radius: 22, maxBortle: 7.2 },
        { name: "Pleiku", lat: 13.9833, lon: 108.0000, radius: 18, maxBortle: 6.8 },
        { name: "Quy Nhơn", lat: 13.7830, lon: 109.2197, radius: 20, maxBortle: 7.2 },
        { name: "Phan Thiết", lat: 10.9289, lon: 108.1021, radius: 18, maxBortle: 6.8 },
        { name: "Vũng Tàu", lat: 10.4114, lon: 107.1362, radius: 24, maxBortle: 7.6 }
    ];

    let currentSpot = VIETNAM_SPOTS[0];
    let weatherDaysCache = [];

    const CACHE_TTL_FORECAST_MS = 30 * 60 * 1000; // 30 phút cho dữ liệu dự báo
    const CACHE_TTL_TERRAIN_MS = 7 * 24 * 3600 * 1000; // 7 ngày cho địa hình DEM

    function escapeJsStr(str) {
        return String(str || '')
            .replace(/\\/g, '\\\\')
            .replace(/'/g, "\\x27")
            .replace(/"/g, "\\x22")
            .replace(/</g, "\\x3c")
            .replace(/>/g, "\\x3e")
            .replace(/[\r\n]/g, ' ');
    }

    function escapeHtml(str) {
        return String(str ?? '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    // Cửa sổ săn mây buổi sáng dùng chung cho Popup, Bảng 48 điểm và Quét nhanh: 04h -> sunrise+2h (tối đa 10h)
    function getMorningEndHr(srHour) {
        return Math.min(10, (srHour ?? 6) + 2);
    }
    function sunriseHourVN(dateObj, lat, lon) {
        const t = SunCalc.getTimes(dateObj, lat, lon).sunrise;
        if (!t || isNaN(t.getTime())) return 6;
        const vn = new Date(t.getTime() + 7 * 3600 * 1000);
        return Math.min(23, vn.getUTCHours() + (vn.getUTCMinutes() >= 30 ? 1 : 0));
    }

    function getCacheItem(key, ttlMs) {
        try {
            const raw = localStorage.getItem(key);
            if (!raw) return null;
            const parsed = JSON.parse(raw);
            if (parsed && (Date.now() - parsed.ts < ttlMs)) {
                return parsed.data;
            }
        } catch (e) {}
        return null;
    }

    function setCacheItem(key, data) {
        try {
            localStorage.setItem(key, JSON.stringify({ ts: Date.now(), data }));
        } catch (e) {
            try {
                Object.keys(localStorage).forEach(k => {
                    if (k.startsWith('sr_spot_') || k.startsWith('sr_dem_')) localStorage.removeItem(k);
                });
                localStorage.setItem(key, JSON.stringify({ ts: Date.now(), data }));
            } catch (e2) {}
        }
    }

    function sleepMs(ms, signal = null) {
        return new Promise((resolve, reject) => {
            if (signal?.aborted) {
                reject(new DOMException('Aborted', 'AbortError'));
                return;
            }
            const timer = setTimeout(() => {
                if (signal) signal.removeEventListener('abort', onAbort);
                resolve();
            }, ms);
            function onAbort() {
                clearTimeout(timer);
                reject(new DOMException('Aborted', 'AbortError'));
            }
            if (signal) signal.addEventListener('abort', onAbort, { once: true });
        });
    }

    const OPENMETEO_PROXY_BASE = "https://openmeteo-proxy.tuandeptrai-thpt.workers.dev";
    const OPENMETEO_DIRECT_BASE = "https://api.open-meteo.com";

    let activeLocationAbortController = null;
    let activeGeoAbortController = null;
    let activeSearchAbortController = null;
    let showAll7Days = false;
    let activeModalTab = 'weather';
    let selectedDayIndex = 0;
    let selectedHourInDay = 6; // Giờ đang soi trên biểu đồ quỹ đạo (0..23)
    let overlayMode = 'ir_sat';
    let gmapStyleMode = 'gmap_dark';
    let searchDebounceTimer = null;
    let savedSpots = JSON.parse(localStorage.getItem('trammay_saved_vn') || localStorage.getItem('dubao_saved_vn') || localStorage.getItem('skyradar_saved_vn') || '[]');

