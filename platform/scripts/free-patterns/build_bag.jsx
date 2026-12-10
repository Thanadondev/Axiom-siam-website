#target illustrator
// Drawstring bag / knapsack: there is no blank bag pattern on the NAS, only team print layouts, so this draws
// one per size from the finished sizes the factory has made (team bags 30x40, 33x44, 34x40 cm; knapsacks
// 35x45, 42x53 cm). Body = one piece folded at the bottom, 25 mm cord channel at the top of each side,
// 10 mm seams, eyelets at the bottom corners (a corner loop piece for people without eyelets). Same output as build.jsx: <Name>_<size>.ai + .pdf with an "Info" layer.
//   cscript run.vbs build_bag.jsx
(function(){
  app.userInteractionLevel = UserInteractionLevel.DONTDISPLAYALERTS;
  var OUT = "C:/Users/User/Desktop/Axiom Free Patterns/07_Drawstring-Bag";
  var MM = 2.834645;
  var SIZES = [[300, 400], [330, 440], [340, 400], [350, 450], [420, 530]]; // finished width x height, mm
  var SEAM = 10, TURN = 10, CHANNEL = 25, EYELET = 25, LOOP_W = 50, LOOP_H = 60;
  var folder = new Folder(OUT); if (!folder.exists) folder.create();

  function font(){
    var names = ["ArialMT", "Arial-BoldMT", "MyriadPro-Regular", "Tahoma"];
    for (var i = 0; i < names.length; i++){ try{ return app.textFonts.getByName(names[i]); }catch(e){} }
    return null;
  }
  function ink(k){ var c = new CMYKColor(); c.cyan = 0; c.magenta = 0; c.yellow = 0; c.black = k; return c; }
  // all coordinates in mm, y downwards from the layout's top-left; converted here
  function line(lay, x1, y1, x2, y2, w, dash, k){
    var p = lay.pathItems.add();
    p.setEntirePath([[x1 * MM, -y1 * MM], [x2 * MM, -y2 * MM]]);
    p.filled = false; p.stroked = true; p.strokeWidth = w; p.strokeColor = ink(k || 100);
    if (dash) p.strokeDashes = dash;
    return p;
  }
  function rect(lay, x, y, w, h, sw, dash, k){
    var r = lay.pathItems.rectangle(-y * MM, x * MM, w * MM, h * MM);
    r.filled = false; r.stroked = true; r.strokeWidth = sw; r.strokeColor = ink(k || 100);
    if (dash) r.strokeDashes = dash;
    return r;
  }
  function text(lay, s, x, y, pt, k){
    var t = lay.textFrames.add(); t.contents = s;
    var f = font(); if (f) t.textRange.characterAttributes.textFont = f;
    t.textRange.characterAttributes.size = pt; t.textRange.characterAttributes.fillColor = ink(k || 100);
    t.position = [x * MM, -y * MM];
    return t;
  }

  for (var i = 0; i < SIZES.length; i++){
    var W = SIZES[i][0], H = SIZES[i][1];
    var name = (W / 10) + "x" + (H / 10), base = "Drawstring-Bag_" + name;
    var cw = W + 2 * SEAM, ch = 2 * (H + TURN);           // body cut size
    var cord = 2 * W + 2 * H + 100;                      // each cord: round both channels, down to the corner, knot
    var nd = app.documents.add(DocumentColorSpace.CMYK, 1000, 1000);
    var lay = nd.layers[0]; lay.name = "Pattern " + name;

    // --- body, cut 1, folded at the bottom; top of the layout at y = 130 (the Info block sits above)
    var x0 = 0, y0 = 130, mid = y0 + ch / 2;
    rect(lay, x0, y0, cw, ch, 1.2);                                                   // cut line
    rect(lay, x0 + SEAM, y0 + TURN, W, ch - 2 * TURN, 0.5, [4, 4], 45);               // sewing line
    line(lay, x0, mid, x0 + cw, mid, 1, [18, 6, 3, 6]);                               // bottom fold
    var ends = [[y0 + TURN, y0 + TURN + CHANNEL], [y0 + ch - TURN, y0 + ch - TURN - CHANNEL]];
    for (var e = 0; e < 2; e++){
      line(lay, x0, ends[e][0], x0 + cw, ends[e][0], 0.7, [8, 4]);                    // fold the edge under here
      line(lay, x0, ends[e][1], x0 + cw, ends[e][1], 0.7, [8, 4]);                    // fold here: channel stitch
      // side seam stops at the channel: notches on both sides
      line(lay, x0, ends[e][1], x0 + 8, ends[e][1], 1.5);
      line(lay, x0 + cw - 8, ends[e][1], x0 + cw, ends[e][1], 1.5);
    }
    // bottom corners: eyelets as the factory makes them (through front and back, after sewing), or a loop in
    // the side seam at the notch for people without eyelets
    for (var s = -1; s <= 1; s += 2){
      var ey = mid + s * EYELET;
      for (var side = 0; side < 2; side++){
        var ex = side ? x0 + cw - SEAM - EYELET : x0 + SEAM + EYELET;
        var c = lay.pathItems.ellipse(-(ey - 5) * MM, (ex - 5) * MM, 10 * MM, 10 * MM);
        c.filled = false; c.stroked = true; c.strokeWidth = 1; c.strokeColor = ink(100);
        line(lay, ex - 8, ey, ex + 8, ey, 0.4); line(lay, ex, ey - 8, ex, ey + 8, 0.4);
      }
      line(lay, x0, ey, x0 + 8, ey, 1.5);
      line(lay, x0 + cw - 8, ey, x0 + cw, ey, 1.5);
    }
    var tx = x0 + SEAM + 12;
    text(lay, "DRAWSTRING BAG " + name + " cm  -  BODY, cut 1", tx, y0 + TURN + CHANNEL + 22, 36);
    text(lay, "Finished " + W + " x " + H + " mm (cord channel " + CHANNEL + " mm included)", tx, y0 + TURN + CHANNEL + 40, 22);
    text(lay, "Seam allowance " + SEAM + " mm; dashed grey = sewing line", tx, y0 + TURN + CHANNEL + 52, 22);
    text(lay, "Top edge: turn under " + TURN + " mm, then fold at the next line to make the " + CHANNEL + " mm channel", tx, y0 + TURN + 6, 18);
    text(lay, "FOLD (bottom of the bag)  -  front above, back below", tx, mid - 14, 26);
    text(lay, "Circles: eyelets (10 mm) through front and back after sewing, as the factory makes them.", tx, mid + EYELET + 12, 18);
    text(lay, "No eyelets? Sew a corner loop into each side seam at the notch by the fold.", tx, mid + EYELET + 20, 18);
    text(lay, "Notches at the top: stop the side seam there so the cord channel stays open.", tx, mid + EYELET + 28, 18);
    text(lay, "Top edge of the back: turn under " + TURN + " mm, then fold at the line above", tx, y0 + ch - TURN - CHANNEL + 8, 18);

    // --- corner loop, cut 2: fold in four lengthwise, then in half round the cord
    var lx = x0 + cw + 30, ly = y0;
    rect(lay, lx, ly, LOOP_W, LOOP_H, 1.2);
    for (var q = 1; q < 4; q++) line(lay, lx + q * LOOP_W / 4, ly, lx + q * LOOP_W / 4, ly + LOOP_H, 0.5, [4, 4], 45);
    text(lay, "CORNER LOOP (if no eyelets)", lx, ly + LOOP_H + 10, 22);
    text(lay, "cut 2", lx, ly + LOOP_H + 20, 22);
    text(lay, "Cord: 2 x about " + Math.round(cord / 10) + " cm", lx, ly + LOOP_H + 40, 22);

    // --- title + scale square on their own layer (as build.jsx)
    var info = nd.layers.add(); info.name = "Info (delete before cutting)";
    rect(info, 0, 0, 100, 100, 1);
    text(info, "100 x 100 mm", 8, 8 + 8, 24);
    var t = text(info, "Axiom Siam  |  Drawstring bag / knapsack  |  Size " + name + " cm\r"
               + "Free pattern for personal / club use. Print or plot at 100% (1:1). Check the square measures 100 x 100 mm.\r"
               + "Solid lines are cut lines; dash-dot = fold at the bottom; dashed = channel folds; short ticks = notches; circles = eyelets.", 120, 0, 28);
    t.paragraphs[0].characterAttributes.size = 60;

    // union, centre on the first artboard (Illustrator's canvas is centred there), artboard + 15 mm margin
    var U = null;
    for (var n = 0; n < nd.pageItems.length; n++){
      var vb = nd.pageItems[n].visibleBounds;
      if (!U) U = vb.slice(0); else { U[0]=Math.min(U[0],vb[0]); U[1]=Math.max(U[1],vb[1]); U[2]=Math.max(U[2],vb[2]); U[3]=Math.min(U[3],vb[3]); }
    }
    var ab0 = nd.artboards[0].artboardRect;
    var sx = (ab0[0] + ab0[2]) / 2 - (U[0] + U[2]) / 2, sy = (ab0[1] + ab0[3]) / 2 - (U[1] + U[3]) / 2;
    for (n = 0; n < nd.pageItems.length; n++){ if (nd.pageItems[n].parent.typename == "Layer") nd.pageItems[n].translate(sx, sy); }
    U = [U[0] + sx, U[1] + sy, U[2] + sx, U[3] + sy];
    var M = 15 * MM;
    nd.artboards[0].artboardRect = [U[0]-M, U[1]+M, U[2]+M, U[3]-M];
    nd.artboards[0].name = name;

    var ao = new IllustratorSaveOptions(); ao.pdfCompatible = true; ao.compressed = true; ao.embedICCProfile = false;
    nd.saveAs(new File(folder.fsName + "/" + base + ".ai"), ao);
    var po = new PDFSaveOptions(); po.preserveEditability = false; po.generateThumbnails = true; po.viewAfterSaving = false;
    po.compatibility = PDFCompatibility.ACROBAT7;
    nd.saveAs(new File(folder.fsName + "/" + base + ".pdf"), po);
    nd.close(SaveOptions.DONOTSAVECHANGES);
  }
})();
