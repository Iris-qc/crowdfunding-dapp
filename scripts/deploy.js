const { deploy } = require("./deployment");
deploy().then(data => console.log("本地工厂", data.factory)).catch(error => {
  console.error(error);
  process.exitCode = 1;
});
