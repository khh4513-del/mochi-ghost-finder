// 맥 앱에 무료 임시 서명(ad-hoc)을 붙임.
// 애플 개발자 서명은 없지만, 서명이 아예 없으면 애플 실리콘 맥에서 "손상된 앱"으로 나오기 쉬워서 넣음.
const { execFileSync } = require('child_process');
const path = require('path');

exports.default = async function (ctx) {
  if (ctx.electronPlatformName !== 'darwin') return;
  const app = path.join(ctx.appOutDir, `${ctx.packager.appInfo.productFilename}.app`);
  execFileSync('codesign', ['--force', '--deep', '--sign', '-', app], { stdio: 'inherit' });
  execFileSync('codesign', ['--verify', '--deep', '--strict', app], { stdio: 'inherit' });
};
